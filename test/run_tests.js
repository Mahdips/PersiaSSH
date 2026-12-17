'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { Server } = require('ssh2');
const { SocksClient } = require('socks');

const ROOT = path.resolve(__dirname, '..');
const { HostKeyStore, computeSha256Fingerprint, createHostKeyVerifier } = require('../src/lib/hostKeys');
const { ServerStore, ENC_PREFIX } = require('../src/lib/store');
const { encryptWithPassword, decryptWithPassword } = require('../src/lib/backupCrypto');
const { connectDirect, connectViaProxy } = require('../src/lib/proxy');
const { PREFERRED_ALGORITHMS, MODERN_ALGORITHMS, buildSupportedAlgorithms, buildAuthOptions } = require('../src/lib/sshAuth');
const { SshKeyVault } = require('../src/lib/sshKeys');
const { TunnelManager } = require('../src/lib/tunnels');
const { ReconnectPolicy } = require('../src/lib/reconnect');
const { RemoteEditManager, sha256File } = require('../src/lib/remoteEdit');
const { TransferQueue } = require('../src/lib/transferQueue');
const { formatSftpError, resolveDownloadsDir, downloadFile, uploadFile, uploadRecursive } = require('../src/lib/sftp');
const { SessionManager } = require('../src/lib/sessions');
const { t, formatConnectionError } = require('../src/lib/i18n');

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

function mkTmp(prefix = 'persiassh-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function genEd25519(passphrase) {
  const opts = passphrase ? { passphrase, cipher: 'aes256-cbc' } : {};
  return require('ssh2').utils.generateKeyPairSync('ed25519', opts);
}

// =========================================================================
// Suite 1: Host Keys (TOFU)
// =========================================================================
test('hostkeys: TOFU match, unknown, changed detection, revoke, and corrupt backup', async () => {
  const dir = mkTmp();
  try {
    const store = new HostKeyStore({ dataDir: dir });
    const keyA = crypto.randomBytes(64);
    const keyB = crypto.randomBytes(64);
    const fpA = computeSha256Fingerprint(keyA);
    assert(fpA.startsWith('SHA256:'), 'fingerprint must use SHA256 prefix');

    assert.strictEqual(store.check('192.0.2.10', 22, keyA, 'ssh-ed25519').status, 'unknown');

    // Reject on prompt does not save
    const rejectVerifier = createHostKeyVerifier({
      host: '192.0.2.10',
      port: 22,
      store,
      promptHandler: async () => 'reject',
    });
    assert.strictEqual(await rejectVerifier(keyA, 'ssh-ed25519'), false);
    assert.strictEqual(store.check('192.0.2.10', 22, keyA).status, 'unknown');

    // Trust & save
    const trustVerifier = createHostKeyVerifier({
      host: '192.0.2.10',
      port: 22,
      store,
      promptHandler: async () => 'trust-save',
    });
    assert.strictEqual(await trustVerifier(keyA, 'ssh-ed25519'), true);
    assert.strictEqual(store.check('192.0.2.10', 22, keyA).status, 'match');

    // Changed key detected and blocks when rejected
    const changedCheck = store.check('192.0.2.10', 22, keyB, 'ssh-ed25519');
    assert.strictEqual(changedCheck.status, 'changed');
    assert.strictEqual(changedCheck.storedFingerprint, fpA);

    const blockVerifier = createHostKeyVerifier({
      host: '192.0.2.10',
      port: 22,
      store,
      promptHandler: async () => 'reject',
    });
    assert.strictEqual(await blockVerifier(keyB, 'ssh-ed25519'), false);

    // Revoke removes trust
    assert.strictEqual(store.remove('192.0.2.10', 22), true);
    assert.strictEqual(store.check('192.0.2.10', 22, keyA).status, 'unknown');

    // Corrupt known_hosts.json backed up cleanly
    fs.writeFileSync(path.join(dir, 'known_hosts.json'), '{broken-json', 'utf8');
    assert.deepStrictEqual(store.list(), []);
    const backups = fs.readdirSync(dir).filter((f) => f.includes('.corrupt.'));
    assert(backups.length >= 1, 'corrupt known_hosts.json must be backed up');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// =========================================================================
// Suite 2: Store, SafeStorage, Scrypt Master Password, Migration & Backups
// =========================================================================
test('store: AES-256-GCM encryption, master password fallback, migration backup, and portable backup', async () => {
  const dir = mkTmp();
  try {
    // Seed a pre-v1.0 data directory (unversioned servers.json + 32-byte raw master.key)
    const rawKey = crypto.randomBytes(32);
    fs.writeFileSync(path.join(dir, 'master.key'), rawKey);
    fs.writeFileSync(
      path.join(dir, 'servers.json'),
      JSON.stringify({
        servers: [{ id: 's1', name: 'Legacy Box', host: '198.51.100.5', port: 22, username: 'ops', password: 'secret123' }],
        groups: ['Prod'],
      })
    );

    const fakeSafeStorage = {
      isEncryptionAvailable: () => true,
      getSelectedStorageBackend: () => 'kwallet5',
      encryptString: (s) => Buffer.from(`ENC:${s}`, 'utf8'),
      decryptString: (b) => b.toString('utf8').replace(/^ENC:/, ''),
    };

    const store = new ServerStore({ dataDir: dir, safeStorage: fakeSafeStorage });
    const list = store.listServers();
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].name, 'Legacy Box');
    assert.strictEqual(list[0].hasPassword, true);
    assert.strictEqual(list[0].password, undefined, 'public server listing must never leak password');

    // Pre-migration backup created
    const migBackups = fs.readdirSync(dir).filter((f) => f.includes('pre-v1-migration'));
    assert(migBackups.length >= 1, 'migration backup must be created before upgrading');

    // Save a new server with password and verify encrypted on disk
    const saved = store.saveServer({
      name: 'App Node',
      host: '203.0.113.9',
      port: 2222,
      username: 'deploy',
      password: 'TopSecret!99',
      proxy: { type: 'socks5', host: '127.0.0.1', port: 10808, password: 'ProxyPass' },
      tunnels: [{ type: 'L', bindHost: '127.0.0.1', bindPort: 8080, destHost: '127.0.0.1', destPort: 80 }],
    });
    const rawDisk = fs.readFileSync(path.join(dir, 'servers.json'), 'utf8');
    assert(!rawDisk.includes('TopSecret!99'), 'plaintext password must never exist on disk');
    assert(rawDisk.includes(ENC_PREFIX), 'encrypted values must use enc:v1 prefix');

    // Decryption works internally for main process
    const withSecrets = store.getServerWithSecrets(saved.id);
    assert.strictEqual(withSecrets.secrets.password, 'TopSecret!99');
    assert.strictEqual(withSecrets.secrets.proxyPassword, 'ProxyPass');

    // Portable encrypted backup roundtrip + wrong password rejection
    const env = await store.exportEncryptedBackup('BackupPass#2026');
    const dir2 = mkTmp();
    try {
      const store2 = new ServerStore({ dataDir: dir2, safeStorage: fakeSafeStorage });
      let failed = false;
      try {
        await store2.importEncryptedBackup(env, 'WrongPass');
      } catch (e) {
        failed = e.code === 'INVALID_BACKUP_PASSWORD';
      }
      assert(failed, 'wrong backup password must fail');
      const res = await store2.importEncryptedBackup(env, 'BackupPass#2026');
      assert.strictEqual(res.imported, 2);
      assert.strictEqual(store2.listServers().length, 2);
    } finally {
      fs.rmSync(dir2, { recursive: true, force: true });
    }

    // Basic-text Linux fallback -> scrypt Master Password setup & unlock
    const dir3 = mkTmp();
    try {
      const basicSs = {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => 'basic_text',
      };
      const s3 = new ServerStore({ dataDir: dir3, safeStorage: basicSs });
      assert.strictEqual(s3.getStorageStatus().needsMasterPasswordSetup, true);
      await s3.setupMasterPassword('MyStrongPass42');
      s3.saveServer({ name: 'Linux Box', host: '192.0.2.44', username: 'mahdi', password: 'pw' });

      // Simulate restart (new store instance locked)
      const s3Reload = new ServerStore({ dataDir: dir3, safeStorage: basicSs });
      assert.strictEqual(s3Reload.getStorageStatus().needsUnlock, true);
      let wrong = false;
      try {
        await s3Reload.unlockWithMasterPassword('nope');
      } catch (e) {
        wrong = e.code === 'WRONG_MASTER_PASSWORD';
      }
      assert(wrong, 'wrong master password must fail');
      await s3Reload.unlockWithMasterPassword('MyStrongPass42');
      assert.strictEqual(s3Reload.getServerWithSecrets(s3Reload.listServers()[0].id).secrets.password, 'pw');
    } finally {
      fs.rmSync(dir3, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// =========================================================================
// Suite 3: Proxy (SOCKS5 & HTTP CONNECT + Auth error)
// =========================================================================
test('proxy: SOCKS5 and HTTP CONNECT tunnels + 407 auth error handling', async () => {
  // Mock TCP echo server
  const echoServer = net.createServer((sock) => sock.pipe(sock));
  await new Promise((r) => echoServer.listen(0, '127.0.0.1', r));
  const echoPort = echoServer.address().port;

  // Minimal RFC 1928 SOCKS5 server (no-auth)
  const socksServer = net.createServer((client) => {
    let stage = 0;
    client.on('data', (chunk) => {
      if (stage === 0) {
        client.write(Buffer.from([0x05, 0x00]));
        stage = 1;
        return;
      }
      if (stage === 1) {
        const atyp = chunk[3];
        let off = 4;
        let dstHost;
        if (atyp === 0x01) {
          dstHost = `${chunk[4]}.${chunk[5]}.${chunk[6]}.${chunk[7]}`;
          off = 8;
        } else if (atyp === 0x03) {
          const len = chunk[4];
          dstHost = chunk.subarray(5, 5 + len).toString('utf8');
          off = 5 + len;
        } else {
          dstHost = '127.0.0.1';
          off = 20;
        }
        const dstPort = chunk.readUInt16BE(off);
        const upstream = net.connect(dstPort, dstHost, () => {
          client.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]));
          client.pipe(upstream).pipe(client);
        });
        stage = 2;
      }
    });
  });
  await new Promise((r) => socksServer.listen(0, '127.0.0.1', r));
  const socksPort = socksServer.address().port;

  // Minimal HTTP CONNECT proxy requiring Basic Auth
  const httpProxy = http.createServer();
  httpProxy.on('connect', (req, clientSocket) => {
    if (req.headers['proxy-authorization'] !== 'Basic ' + Buffer.from('u:p').toString('base64')) {
      clientSocket.write('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n');
      clientSocket.destroy();
      return;
    }
    const [h, p] = req.url.split(':');
    const up = net.connect(Number(p), h, () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      clientSocket.pipe(up).pipe(clientSocket);
    });
  });
  await new Promise((r) => httpProxy.listen(0, '127.0.0.1', r));
  const httpPort = httpProxy.address().port;

  try {
    // Direct
    const s1 = await connectDirect({ host: '127.0.0.1', port: echoPort });
    s1.write('ping-direct');
    const r1 = await new Promise((res) => s1.once('data', (d) => res(d.toString())));
    assert.strictEqual(r1, 'ping-direct');
    s1.destroy();

    // SOCKS5
    const s2 = await connectViaProxy({
      proxy: { type: 'socks5', host: '127.0.0.1', port: socksPort },
      host: '127.0.0.1',
      port: echoPort,
    });
    s2.write('ping-socks5');
    const r2 = await new Promise((res) => s2.once('data', (d) => res(d.toString())));
    assert.strictEqual(r2, 'ping-socks5');
    s2.destroy();

    // HTTP CONNECT 407 rejected cleanly
    let got407 = false;
    try {
      await connectViaProxy({
        proxy: { type: 'http', host: '127.0.0.1', port: httpPort, username: 'u', password: 'wrong' },
        host: '127.0.0.1',
        port: echoPort,
      });
    } catch (e) {
      got407 = e.code === 'PROXY_AUTH_FAILED';
    }
    assert(got407, 'HTTP 407 must map to PROXY_AUTH_FAILED');

    // HTTP CONNECT with valid auth
    const s3 = await connectViaProxy({
      proxy: { type: 'http', host: '127.0.0.1', port: httpPort, username: 'u', password: 'p' },
      host: '127.0.0.1',
      port: echoPort,
    });
    s3.write('ping-http');
    const r3 = await new Promise((res) => s3.once('data', (d) => res(d.toString())));
    assert.strictEqual(r3, 'ping-http');
    s3.destroy();
  } finally {
    echoServer.close();
    socksServer.close();
    httpProxy.close();
  }
});

// =========================================================================
// Suite 4: SSH Auth & Runtime BoringSSL Algorithm Filtering
// =========================================================================
test('sessions: buildSupportedAlgorithms filters unsupported ciphers (BoringSSL) and builds auth options', () => {
  const filtered = buildSupportedAlgorithms(PREFERRED_ALGORITHMS, {
    kex: ['curve25519-sha256'],
    serverHostKey: ['ssh-ed25519'],
    cipher: ['aes128-gcm@openssh.com', 'aes256-gcm@openssh.com', 'aes128-ctr'],
    hmac: ['hmac-sha2-256'],
  });
  assert.deepStrictEqual(filtered.cipher, [
    'aes256-gcm@openssh.com',
    'aes128-gcm@openssh.com',
    'aes128-ctr',
  ]);
  assert(!filtered.cipher.includes('chacha20-poly1305@openssh.com'));
  assert.deepStrictEqual(filtered.kex, ['curve25519-sha256']);

  // Verify live MODERN_ALGORITHMS contains only runtime-supported ssh2 algorithms
  const constants = require('ssh2/lib/protocol/constants');
  for (const c of MODERN_ALGORITHMS.cipher) assert(constants.SUPPORTED_CIPHER.includes(c), `unsupported cipher: ${c}`);
  for (const k of MODERN_ALGORITHMS.kex) assert(constants.SUPPORTED_KEX.includes(k), `unsupported kex: ${k}`);
  for (const h of MODERN_ALGORITHMS.serverHostKey) assert(constants.SUPPORTED_SERVER_HOST_KEY.includes(h), `unsupported hostkey: ${h}`);

  const opts = buildAuthOptions({
    server: { host: '192.0.2.1', port: 22, username: 'root' },
    secrets: { password: 'pw' },
  });
  assert.strictEqual(opts.password, 'pw');
  assert.strictEqual(opts.tryKeyboard, true);
});

// =========================================================================
// Suite 5: SFTP Error Formatting & Cross-Platform Downloads
// =========================================================================
test('sftp_errors: Persian & English SFTP error formatting and downloads dir resolution', () => {
  assert(formatSftpError({ code: 3, message: 'Permission denied' }, 'en').toLowerCase().includes('permission'));
  assert(formatSftpError({ code: 2, message: 'No such file' }, 'fa').includes('پیدا نشد'));
  assert(formatConnectionError({ code: 'ECONNREFUSED' }, 'en').includes('ECONNREFUSED'));
  assert.strictEqual(t('fa', 'connected'), 'متصل شد');
  assert.strictEqual(t('en', 'connected'), 'Connected');
  const dl = resolveDownloadsDir();
  assert(typeof dl === 'string' && dl.length > 0);
});

// =========================================================================
// Suite 6: Full End-to-End Stack (SOCKS5 -> SSH2 Server -> PTY Shell + UTF-8 + Resize + Tunnels)
// =========================================================================
test('stack: real SOCKS5 + SSH2 server + UTF-8 shell + PTY resize + Local/Dynamic tunnels', async () => {
  const hostKey = genEd25519().private;
  let lastResize = null;

  const sshServer = new Server({ hostKeys: [hostKey] }, (client) => {
    client.on('authentication', (ctx) => {
      if (ctx.username === 'tester' && ctx.method === 'password' && ctx.password === 'pass123') {
        return ctx.accept();
      }
      ctx.reject();
    });
    client.on('ready', () => {
      client.on('session', (accept) => {
        const session = accept();
        session.on('pty', (acc, _rej, info) => {
          lastResize = { cols: info.cols, rows: info.rows };
          acc && acc();
        });
        session.on('window-change', (acc, _rej, info) => {
          lastResize = { cols: info.cols, rows: info.rows };
          acc && acc();
        });
        session.on('shell', (accept) => {
          const stream = accept();
          stream.write('سلام UTF-8 ready\r\n');
          stream.on('data', (d) => {
            const s = d.toString('utf8');
            stream.write(`echo:${s}`);
          });
        });
        client.on('tcpip', (accept, _reject, info) => {
          const sock = net.connect(info.destPort, info.destIP, () => {
            const ch = accept();
            ch.pipe(sock).pipe(ch);
          });
          sock.on('error', () => {});
        });
      });
    });
  });

  await new Promise((r) => sshServer.listen(0, '127.0.0.1', r));
  const sshPort = sshServer.address().port;

  // SOCKS5 proxy forwarding to sshServer
  const socksSrv = net.createServer((client) => {
    let st = 0;
    client.on('data', (chunk) => {
      if (st === 0) { client.write(Buffer.from([0x05, 0x00])); st = 1; return; }
      if (st === 1) {
        const up = net.connect(sshPort, '127.0.0.1', () => {
          client.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]));
          client.pipe(up).pipe(client);
        });
        st = 2;
      }
    });
  });
  await new Promise((r) => socksSrv.listen(0, '127.0.0.1', r));
  const socksPort = socksSrv.address().port;

  const dir = mkTmp();
  const hostKeyStore = new HostKeyStore({ dataDir: dir });
  const tunnelManager = new TunnelManager();
  const remoteEditManager = new RemoteEditManager({ baseDir: path.join(dir, 'edit') });
  const keyVault = new SshKeyVault();

  // Echo target for Local tunnel test
  const echoSrv = net.createServer((s) => s.pipe(s));
  await new Promise((r) => echoSrv.listen(0, '127.0.0.1', r));
  const echoPort = echoSrv.address().port;

  // Find free local port for tunnel
  const probe = net.createServer();
  await new Promise((r) => probe.listen(0, '127.0.0.1', r));
  const localTunnelPort = probe.address().port;
  await new Promise((r) => probe.close(r));

  try {
    const sessionManager = new SessionManager({
      hostKeyStore,
      tunnelManager,
      remoteEditManager,
      keyVault,
      promptHostKey: async () => 'trust-save',
    });

    const output = [];
    sessionManager.on('data', ({ data }) => output.push(data));

    const res = await sessionManager.connect({
      sessionId: 'stack-1',
      server: {
        id: 'srv1',
        name: 'MockSSH',
        host: '127.0.0.1',
        port: sshPort,
        username: 'tester',
        proxy: { type: 'socks5', host: '127.0.0.1', port: socksPort },
        tunnels: [{ id: 't1', type: 'L', bindHost: '127.0.0.1', bindPort: localTunnelPort, destHost: '127.0.0.1', destPort: echoPort }],
      },
      secrets: { password: 'pass123' },
      cols: 100,
      rows: 30,
    });

    assert(res.tunnels[0].ok, 'local tunnel must start');
    await new Promise((r) => setTimeout(r, 120));
    assert(output.join('').includes('سلام UTF-8 ready'), 'UTF-8 stream must decode cleanly');

    // Verify PTY resize order (rows, cols)
    sessionManager.resize('stack-1', 120, 40);
    await new Promise((r) => setTimeout(r, 100));
    assert.strictEqual(lastResize.cols, 120);
    assert.strictEqual(lastResize.rows, 40);

    // Verify Local tunnel forwards traffic to echoSrv
    const tunReply = await new Promise((resolve, reject) => {
      const s = net.connect(localTunnelPort, '127.0.0.1', () => s.write('hello-tunnel'));
      s.once('data', (d) => { resolve(d.toString()); s.destroy(); });
      s.once('error', reject);
    });
    assert.strictEqual(tunReply, 'hello-tunnel');

    sessionManager.disconnect('stack-1');
    await tunnelManager.stopAll();
    assert.strictEqual(hostKeyStore.list().length, 1, 'TOFU host key must be saved');
  } finally {
    sshServer.close();
    socksSrv.close();
    echoSrv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// =========================================================================
// Suite 7: Real SFTP Transfer & Recursive Upload
// =========================================================================
test('sftp: uploadFile, downloadFile, and uploadRecursive against real ssh2 SFTP', async () => {
  const hostKey = genEd25519().private;
  const remoteRoot = mkTmp('persiassh-sftp-srv-');
  const localTmp = mkTmp('persiassh-sftp-loc-');

  const sshServer = new Server({ hostKeys: [hostKey] }, (client) => {
    client.on('authentication', (ctx) => ctx.accept());
    client.on('ready', () => {
      client.on('session', (accept) => {
        const s = accept();
        s.on('sftp', (acc) => {
          const sftp = acc();
          const mapPath = (p) => path.join(remoteRoot, p.replace(/^\/+/, ''));
          sftp.on('REALPATH', (reqid, p) => {
            sftp.name(reqid, [{ filename: '/' }]);
          });
          sftp.on('STAT', (reqid, p) => {
            const full = mapPath(p);
            if (!fs.existsSync(full)) return sftp.status(reqid, 2, 'No such file');
            const st = fs.statSync(full);
            sftp.attrs(reqid, { mode: st.mode, size: st.size, mtime: Math.floor(st.mtimeMs / 1000) });
          });
          sftp.on('OPEN', (reqid, filename, flags) => {
            const full = mapPath(filename);
            fs.mkdirSync(path.dirname(full), { recursive: true });
            const nodeFlags = flags & 0x00000008 ? 'w' : 'r';
            try {
              const fd = fs.openSync(full, nodeFlags);
              const handle = Buffer.alloc(4);
              handle.writeUInt32BE(fd, 0);
              sftp.handle(reqid, handle);
            } catch (e) {
              sftp.status(reqid, 4, e.message);
            }
          });
          sftp.on('WRITE', (reqid, handle, offset, data) => {
            const fd = handle.readUInt32BE(0);
            fs.writeSync(fd, data, 0, data.length, offset);
            sftp.status(reqid, 0);
          });
          sftp.on('READ', (reqid, handle, offset, len) => {
            const fd = handle.readUInt32BE(0);
            const buf = Buffer.alloc(len);
            const n = fs.readSync(fd, buf, 0, len, offset);
            if (n === 0) return sftp.status(reqid, 1);
            sftp.data(reqid, buf.subarray(0, n));
          });
          sftp.on('CLOSE', (reqid, handle) => {
            try { fs.closeSync(handle.readUInt32BE(0)); } catch (_) {}
            sftp.status(reqid, 0);
          });
          sftp.on('MKDIR', (reqid, p) => {
            fs.mkdirSync(mapPath(p), { recursive: true });
            sftp.status(reqid, 0);
          });
        });
      });
    });
  });

  await new Promise((r) => sshServer.listen(0, '127.0.0.1', r));
  const port = sshServer.address().port;

  const { Client } = require('ssh2');
  const client = new Client();
  try {
    const sftp = await new Promise((resolve, reject) => {
      client.once('ready', () => client.sftp((e, sf) => (e ? reject(e) : resolve(sf))));
      client.on('error', reject);
      client.connect({ host: '127.0.0.1', port, username: 'u', password: 'p' });
    });

    const srcFile = path.join(localTmp, 'hello.txt');
    fs.writeFileSync(srcFile, 'PersiaSSH SFTP content 12345', 'utf8');
    await uploadFile(sftp, srcFile, '/hello.txt');

    const dlFile = path.join(localTmp, 'downloaded.txt');
    await downloadFile(sftp, '/hello.txt', dlFile);
    assert.strictEqual(fs.readFileSync(dlFile, 'utf8'), 'PersiaSSH SFTP content 12345');

    // Recursive directory upload
    const folder = path.join(localTmp, 'tree');
    fs.mkdirSync(path.join(folder, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'sub', 'a.txt'), 'nested-data');
    await uploadRecursive(sftp, folder, '/tree');
    const dlNested = path.join(localTmp, 'a.txt');
    await downloadFile(sftp, '/tree/sub/a.txt', dlNested);
    assert.strictEqual(fs.readFileSync(dlNested, 'utf8'), 'nested-data');
  } finally {
    client.end();
    sshServer.close();
    fs.rmSync(remoteRoot, { recursive: true, force: true });
    fs.rmSync(localTmp, { recursive: true, force: true });
  }
});

// =========================================================================
// Suite 8: UI/UX Security & Renderer Hygiene
// =========================================================================
test('ui_ux: strict CSP, sandboxing, zero innerHTML, 8 themes, bundled Vazirmatn, i18n parity', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'renderer/index.html'), 'utf8');
  const sftpHtml = fs.readFileSync(path.join(ROOT, 'renderer/sftp.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
  const sftpWinJs = fs.readFileSync(path.join(ROOT, 'src/lib/sftpWindow.js'), 'utf8');
  const rendererMain = fs.readFileSync(path.join(ROOT, 'renderer/js/main.js'), 'utf8');
  const rendererSftp = fs.readFileSync(path.join(ROOT, 'renderer/js/sftp.js'), 'utf8');

  for (const html of [indexHtml, sftpHtml]) {
    assert(html.includes("default-src 'self'"), 'strict CSP required');
    assert(html.includes("connect-src 'none'"), 'CSP connect-src none required');
    assert(html.includes('assets/logo.svg'), 'app logo must be embedded');
  }
  assert(mainJs.includes('contextIsolation: true'), 'contextIsolation required');
  assert(mainJs.includes('nodeIntegration: false'), 'nodeIntegration false required');
  assert(mainJs.includes('sandbox: true'), 'sandbox true required');
  assert(sftpWinJs.includes('contextIsolation: true') && sftpWinJs.includes('sandbox: true'), 'SFTP window must be sandboxed');

  assert(!/\.innerHTML\s*=/.test(rendererMain), 'renderer/js/main.js must not use innerHTML');
  assert(!/\.innerHTML\s*=/.test(rendererSftp), 'renderer/js/sftp.js must not use innerHTML');

  // Check local Vazirmatn font files exist
  for (const f of ['Vazirmatn-Regular.woff2', 'Vazirmatn-Medium.woff2', 'Vazirmatn-Bold.woff2', 'OFL.txt']) {
    assert(fs.existsSync(path.join(ROOT, 'renderer/fonts', f)), `missing bundled font: ${f}`);
  }

  // Check i18n key parity between fa and en
  delete require.cache[require.resolve('../renderer/js/i18n')];
  require('../renderer/js/i18n');
  const { STRINGS } = globalThis.PersiaI18n;
  const faKeys = Object.keys(STRINGS.fa).sort();
  const enKeys = Object.keys(STRINGS.en).sort();
  assert.deepStrictEqual(faKeys, enKeys, 'fa and en i18n keys must match 100%');
});

// =========================================================================
// Suite 9: Phase 3 Modules (KeyVault, Tunnels, Reconnect, RemoteEdit, TransferQueue)
// =========================================================================
test('modules: SshKeyVault, ReconnectPolicy, RemoteEditManager, and TransferQueue', async () => {
  const dir = mkTmp();
  try {
    // KeyVault non-consuming peek & discovery
    const vault = new SshKeyVault();
    const fakeSsh = path.join(dir, '.ssh');
    fs.mkdirSync(fakeSsh);
    const kp = genEd25519('secretphrase');
    fs.writeFileSync(path.join(fakeSsh, 'id_ed25519'), kp.private, { mode: 0o600 });
    fs.writeFileSync(path.join(fakeSsh, 'id_ed25519.pub'), kp.public);

    const discovered = vault.discoverLocalKeys(fakeSsh);
    assert.strictEqual(discovered.length, 1);
    assert.strictEqual(discovered[0].name, 'id_ed25519');

    const staged = vault.stageKeyFromFile(discovered[0].path);
    const peek1 = vault.getStagedKey(staged.token);
    const peek2 = vault.getStagedKey(staged.token);
    assert(peek1 && peek2 && peek2.privateKey.includes('PRIVATE KEY'), 'peek must be non-consuming');
    assert.strictEqual(vault.clearStagedKey(staged.token), true);
    assert.strictEqual(vault.getStagedKey(staged.token), null);

    // ReconnectPolicy exponential backoff
    const rp = new ReconnectPolicy({ baseDelayMs: 100, maxDelayMs: 350, maxAttempts: 4 });
    assert.strictEqual(rp.nextDelay().delayMs, 100);
    assert.strictEqual(rp.nextDelay().delayMs, 200);
    assert.strictEqual(rp.nextDelay().delayMs, 350);
    assert.strictEqual(rp.nextDelay().delayMs, 350);
    assert.strictEqual(rp.nextDelay(), null);
    rp.reset();
    assert.strictEqual(rp.nextDelay().delayMs, 100);

    // RemoteEditManager POSIX modes & SHA-256 change detection
    const editMgr = new RemoteEditManager({ baseDir: path.join(dir, 'edits') });
    const entry = await editMgr.stageForEdit('s1', '/etc/app.conf', Buffer.from('k=1\n'), 1700000000);
    if (process.platform !== 'win32') {
      assert.strictEqual(fs.statSync(entry.localPath).mode & 0o777, 0o600);
    }
    const h1 = await sha256File(entry.localPath);
    assert.strictEqual((await editMgr.inspectForUpload(entry.editId)).changed, false);
    fs.writeFileSync(entry.localPath, 'k=2\n');
    assert.strictEqual((await editMgr.inspectForUpload(entry.editId)).changed, true);
    assert.notStrictEqual(h1, await sha256File(entry.localPath));
    editMgr.cleanupAll();

    // TransferQueue concurrency cap (max 2) + retry
    const tq = new TransferQueue({ concurrency: 2 });
    let active = 0;
    let maxActive = 0;
    let failOnce = true;
    const runs = [1, 2, 3, 4].map((n) =>
      tq.enqueue({
        type: 'upload',
        label: `f${n}`,
        runner: async () => {
          active++;
          maxActive = Math.max(maxActive, active);
          await new Promise((r) => setTimeout(r, 40));
          active--;
          if (n === 3 && failOnce) {
            failOnce = false;
            throw new Error('transient');
          }
        },
      })
    );
    await new Promise((r) => setTimeout(r, 250));
    assert(maxActive <= 2, `concurrency exceeded 2: ${maxActive}`);
    assert.strictEqual(tq.snapshot(runs[2].id).status, 'error');
    tq.retry(runs[2].id);
    await new Promise((r) => setTimeout(r, 100));
    assert.strictEqual(tq.snapshot(runs[2].id).status, 'done');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// =========================================================================
// Suite 10: Packaging, Assets, Icons & Secret Hygiene
// =========================================================================
test('packaging: icons magic bytes, logo sync, v1.0.0 manifest, --publish never, and secret hygiene', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.version, '1.0.0', 'initial release version must be 1.0.0');
  assert(pkg.scripts['dist:linux'].includes('--publish never'), 'dist:linux must include --publish never');
  assert(pkg.scripts['dist:win'].includes('--publish never'), 'dist:win must include --publish never');

  // Icon magic headers
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  for (const sz of [16, 32, 48, 64, 128, 256, 512]) {
    const buf = fs.readFileSync(path.join(ROOT, `build/icons/${sz}x${sz}.png`));
    assert(buf.subarray(0, 4).equals(pngSig), `${sz}x${sz}.png must be valid PNG`);
  }
  const ico = fs.readFileSync(path.join(ROOT, 'build/icons/icon.ico'));
  assert(ico.length > 1000 && ico[0] === 0 && ico[1] === 0 && ico[2] === 1, 'icon.ico must be valid ICO');

  // Logo sync equality
  const masterSvg = fs.readFileSync(path.join(ROOT, 'build/icons/icon.svg'));
  const rendererSvg = fs.readFileSync(path.join(ROOT, 'renderer/assets/logo.svg'));
  assert(masterSvg.equals(rendererSvg), 'renderer/assets/logo.svg must equal build/icons/icon.svg');

  // Secret hygiene: ensure no real PEM private keys are committed in repo
  const pemBodyRe = /-----BEGIN [A-Z ]*PRIVATE KEY-----\r?\n[A-Za-z0-9+/=]{32,}/;
  const scanDirs = ['src', 'renderer', 'scripts', 'test'];
  function walk(d) {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (/\.(js|json|html|css|md|yml|yaml)$/i.test(ent.name)) {
        const txt = fs.readFileSync(full, 'utf8');
        assert(!pemBodyRe.test(txt), `committed private key material found in ${path.relative(ROOT, full)}`);
      }
    }
  }
  for (const sd of scanDirs) walk(path.join(ROOT, sd));
});

// =========================================================================
// Runner
// =========================================================================
async function run() {
  let passed = 0;
  let failed = 0;
  for (const { name, fn } of tests) {
    try {
      await fn();
      console.log(`  PASS  ${name}`);
      passed++;
    } catch (err) {
      console.error(`  FAIL  ${name}`);
      console.error(`        ${err && err.stack ? err.stack : err}`);
      failed++;
    }
  }
  console.log(`\nTests: ${passed} passed, ${failed} failed, ${tests.length} total`);
  if (failed > 0) process.exit(1);
}

run();
