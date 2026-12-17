'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ENC_PREFIX = 'enc:v1:';

function defaultDataDir() {
  try {
    const { app } = require('electron');
    if (app && typeof app.getPath === 'function') {
      return app.getPath('userData');
    }
  } catch (_) {
    // Running outside Electron (unit tests)
  }
  return path.join(process.cwd(), '.persiassh-test-data');
}

function isEncryptedValue(val) {
  return typeof val === 'string' && val.startsWith(ENC_PREFIX);
}

class ServerStore {
  constructor(options = {}) {
    this._customDir = options.dataDir || null;
    this._safeStorage = options.safeStorage || null;
    this._masterKey = null;
    this._masterPassMode = false;
    this._data = null;
  }

  _dir() {
    return this._customDir || defaultDataDir();
  }

  _serversPath() {
    return path.join(this._dir(), 'servers.json');
  }

  _masterKeyPath() {
    return path.join(this._dir(), 'master.key');
  }

  _uiPrefsPath() {
    return path.join(this._dir(), 'ui-prefs.json');
  }

  _backupFile(filePath, reason = 'bak') {
    if (!fs.existsSync(filePath)) return null;
    const dst = `${filePath}.${reason}.${Date.now()}.bak`;
    fs.copyFileSync(filePath, dst);
    return dst;
  }

  _getSafeStorage() {
    if (this._safeStorage) return this._safeStorage;
    try {
      const { safeStorage } = require('electron');
      return safeStorage || null;
    } catch (_) {
      return null;
    }
  }

  hasStrongOsKeyring() {
    const ss = this._getSafeStorage();
    if (!ss || typeof ss.isEncryptionAvailable !== 'function') return false;
    try {
      if (!ss.isEncryptionAvailable()) return false;
      if (typeof ss.getSelectedStorageBackend === 'function') {
        const backend = ss.getSelectedStorageBackend();
        if (backend === 'basic_text') return false;
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  getStorageStatus() {
    const hasKeyFile = fs.existsSync(this._masterKeyPath());
    const strongKeyring = this.hasStrongOsKeyring();
    let isMasterPassFile = false;
    if (hasKeyFile) {
      try {
        const raw = fs.readFileSync(this._masterKeyPath(), 'utf8');
        const parsed = JSON.parse(raw);
        isMasterPassFile = Boolean(parsed && parsed.mode === 'master-password');
      } catch (_) {
        isMasterPassFile = false;
      }
    }
    return {
      initialized: !hasKeyFile || Boolean(this._masterKey) || (strongKeyring && !isMasterPassFile),
      needsMasterPasswordSetup: !hasKeyFile && !strongKeyring,
      needsUnlock: hasKeyFile && isMasterPassFile && !this._masterKey,
      hasKeyFile,
      backend: strongKeyring && !isMasterPassFile ? 'os-keyring' : 'master-password',
    };
  }

  _ensureKey() {
    if (this._masterKey) return this._masterKey;
    const dir = this._dir();
    fs.mkdirSync(dir, { recursive: true });
    const keyPath = this._masterKeyPath();

    if (this.hasStrongOsKeyring()) {
      const ss = this._getSafeStorage();
      if (fs.existsSync(keyPath)) {
        const raw = fs.readFileSync(keyPath);
        // Try safeStorage format (prefixed with "ss:")
        if (raw.subarray(0, 3).toString('utf8') === 'ss:') {
          this._masterKey = Buffer.from(ss.decryptString(raw.subarray(3)), 'base64');
          this._masterPassMode = false;
          return this._masterKey;
        }
        // Legacy v1.x raw 32-byte key migration: back up original master.key and re-wrap with safeStorage
        if (raw.length === 32) {
          this._backupFile(keyPath, 'pre-v1-migration');
          const wrapped = Buffer.concat([Buffer.from('ss:', 'utf8'), ss.encryptString(raw.toString('base64'))]);
          fs.writeFileSync(keyPath, wrapped, { mode: 0o600 });
          this._masterKey = raw;
          this._masterPassMode = false;
          return this._masterKey;
        }
      }
      const fresh = crypto.randomBytes(32);
      const wrapped = Buffer.concat([Buffer.from('ss:', 'utf8'), ss.encryptString(fresh.toString('base64'))]);
      fs.writeFileSync(keyPath, wrapped, { mode: 0o600 });
      this._masterKey = fresh;
      this._masterPassMode = false;
      return this._masterKey;
    }

    // No OS keyring available (e.g., headless Linux basic_text):
    // If an existing legacy 32-byte key exists, keep using it seamlessly; otherwise require Master Password.
    if (fs.existsSync(keyPath)) {
      const raw = fs.readFileSync(keyPath);
      if (raw.length === 32) {
        this._masterKey = raw;
        this._masterPassMode = false;
        return this._masterKey;
      }
      throw new Error('MASTER_PASSWORD_REQUIRED');
    }

    throw new Error('MASTER_PASSWORD_REQUIRED');
  }

  async setupMasterPassword(password) {
    if (!password || String(password).length < 6) {
      throw new Error('MASTER_PASSWORD_TOO_SHORT');
    }
    const { deriveKeyScrypt } = require('./backupCrypto');
    const dir = this._dir();
    fs.mkdirSync(dir, { recursive: true });
    const keyPath = this._masterKeyPath();

    let dataKey = this._masterKey;
    if (!dataKey && fs.existsSync(keyPath)) {
      // Re-encrypting an existing master.key with a new password
      if (this.hasStrongOsKeyring()) {
        dataKey = this._ensureKey();
      } else {
        throw new Error('MASTER_PASSWORD_ALREADY_SET');
      }
    }
    if (!dataKey) {
      dataKey = crypto.randomBytes(32);
    }

    const salt = crypto.randomBytes(16);
    const kek = await deriveKeyScrypt(password, salt);
    try {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', kek, iv);
      const ct = Buffer.concat([cipher.update(dataKey), cipher.final()]);
      const tag = cipher.getAuthTag();
      const record = {
        v: 1,
        mode: 'master-password',
        kdf: 'scrypt',
        params: { N: 16384, r: 8, p: 1 },
        salt: salt.toString('base64'),
        iv: iv.toString('base64'),
        tag: tag.toString('base64'),
        ct: ct.toString('base64'),
      };
      const tmp = `${keyPath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(record, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, keyPath);
      this._masterKey = dataKey;
      this._masterPassMode = true;
      return { ok: true };
    } finally {
      kek.fill(0);
    }
  }

  async unlockWithMasterPassword(password) {
    const { deriveKeyScrypt } = require('./backupCrypto');
    const keyPath = this._masterKeyPath();
    if (!fs.existsSync(keyPath)) throw new Error('NO_MASTER_KEY');
    const raw = fs.readFileSync(keyPath, 'utf8');
    let record;
    try {
      record = JSON.parse(raw);
    } catch (_) {
      throw new Error('CORRUPT_MASTER_KEY');
    }
    if (!record || record.mode !== 'master-password') {
      throw new Error('NOT_MASTER_PASSWORD_MODE');
    }
    const salt = Buffer.from(record.salt, 'base64');
    const iv = Buffer.from(record.iv, 'base64');
    const tag = Buffer.from(record.tag, 'base64');
    const ct = Buffer.from(record.ct, 'base64');
    const kek = await deriveKeyScrypt(password, salt);
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', kek, iv);
      decipher.setAuthTag(tag);
      const dataKey = Buffer.concat([decipher.update(ct), decipher.final()]);
      this._masterKey = dataKey;
      this._masterPassMode = true;
      return { ok: true };
    } catch (_) {
      const err = new Error('WRONG_MASTER_PASSWORD');
      err.code = 'WRONG_MASTER_PASSWORD';
      throw err;
    } finally {
      kek.fill(0);
    }
  }

  _encryptSecret(plaintext) {
    if (plaintext === undefined || plaintext === null || plaintext === '') return '';
    const key = this._ensureKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ct = Buffer.concat([cipher.update(Buffer.from(String(plaintext), 'utf8')), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${ENC_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${ct.toString('base64')}`;
  }

  _decryptSecret(value) {
    if (!value) return '';
    if (!isEncryptedValue(value)) return String(value);
    const key = this._ensureKey();
    const parts = value.slice(ENC_PREFIX.length).split(':');
    if (parts.length !== 3) throw new Error('CORRUPT_ENCRYPTED_FIELD');
    const iv = Buffer.from(parts[0], 'base64');
    const tag = Buffer.from(parts[1], 'base64');
    const ct = Buffer.from(parts[2], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  }

  _loadRaw() {
    if (this._data) return this._data;
    const fp = this._serversPath();
    if (!fs.existsSync(fp)) {
      this._data = { version: 1, groups: [], servers: [], snippets: [] };
      return this._data;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
      if (parsed && Array.isArray(parsed.servers)) {
        // Back up pre-v1.0 schemas before migrating in-memory
        if (!parsed.version || parsed.version < 1 || !Array.isArray(parsed.snippets)) {
          this._backupFile(fp, 'pre-v1-migration');
        }
        this._data = {
          version: 1,
          groups: Array.isArray(parsed.groups) ? parsed.groups : [],
          servers: parsed.servers,
          snippets: Array.isArray(parsed.snippets) ? parsed.snippets : [],
        };
        return this._data;
      }
      this._backupFile(fp, 'corrupt');
    } catch (_) {
      this._backupFile(fp, 'corrupt');
    }
    this._data = { version: 1, groups: [], servers: [], snippets: [] };
    return this._data;
  }

  _persist() {
    const fp = this._serversPath();
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    const tmp = `${fp}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this._data, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, fp);
  }

  _toPublicServer(s) {
    return {
      id: s.id,
      name: s.name,
      host: s.host,
      port: Number(s.port) || 22,
      username: s.username,
      authType: s.authType || (s.hasPassword ? 'password' : 'key'),
      hasPassword: Boolean(s.passwordEnc || s.password),
      hasPassphrase: Boolean(s.passphraseEnc || s.passphrase),
      hasPrivateKey: Boolean(s.privateKeyEnc || s.privateKey || s.keyToken),
      keyToken: s.keyToken || null,
      keyName: s.keyName || null,
      proxy: s.proxy ? { ...s.proxy, hasPassword: Boolean(s.proxy.passwordEnc || s.proxy.password) } : null,
      tunnels: Array.isArray(s.tunnels) ? s.tunnels.map((t) => ({ ...t })) : [],
      group: s.group || '',
      createdAt: s.createdAt || null,
      updatedAt: s.updatedAt || null,
    };
  }

  listServers() {
    const data = this._loadRaw();
    return data.servers.map((s) => this._toPublicServer(s));
  }

  getServerPublic(id) {
    const data = this._loadRaw();
    const found = data.servers.find((s) => s.id === id);
    return found ? this._toPublicServer(found) : null;
  }

  // Main-process ONLY: returns decrypted secrets for SSH/SFTP/proxy dialers.
  getServerWithSecrets(id) {
    const data = this._loadRaw();
    const found = data.servers.find((s) => s.id === id);
    if (!found) return null;
    const server = { ...found };
    const secrets = {
      password: this._decryptSecret(found.passwordEnc || found.password || ''),
      passphrase: this._decryptSecret(found.passphraseEnc || found.passphrase || ''),
      privateKey: this._decryptSecret(found.privateKeyEnc || found.privateKey || ''),
      proxyPassword: found.proxy ? this._decryptSecret(found.proxy.passwordEnc || found.proxy.password || '') : '',
    };
    return { server, secrets };
  }

  saveServer(input) {
    const data = this._loadRaw();
    const now = new Date().toISOString();
    const id = input.id || crypto.randomUUID();
    const idx = data.servers.findIndex((s) => s.id === id);
    const prev = idx >= 0 ? data.servers[idx] : {};

    const record = {
      id,
      name: String(input.name || input.host || 'Server').trim(),
      host: String(input.host || '').trim(),
      port: Number(input.port) || 22,
      username: String(input.username || '').trim(),
      authType: input.authType || prev.authType || 'password',
      group: String(input.group || '').trim(),
      keyToken: input.keyToken !== undefined ? (input.keyToken || null) : (prev.keyToken || null),
      keyName: input.keyName !== undefined ? (input.keyName || null) : (prev.keyName || null),
      passwordEnc: prev.passwordEnc || '',
      passphraseEnc: prev.passphraseEnc || '',
      privateKeyEnc: prev.privateKeyEnc || '',
      proxy: null,
      tunnels: Array.isArray(input.tunnels)
        ? input.tunnels
            .filter((t) => t && t.type && t.bindPort)
            .map((t) => ({
              id: t.id || crypto.randomUUID(),
              type: t.type,
              bindHost: String(t.bindHost || '127.0.0.1').trim(),
              bindPort: Number(t.bindPort),
              destHost: String(t.destHost || '127.0.0.1').trim(),
              destPort: t.destPort ? Number(t.destPort) : null,
              enabled: t.enabled !== false,
            }))
        : (prev.tunnels || []),
      createdAt: prev.createdAt || now,
      updatedAt: now,
    };

    if (typeof input.password === 'string' && input.password.length > 0) {
      record.passwordEnc = this._encryptSecret(input.password);
    } else if (input.clearPassword) {
      record.passwordEnc = '';
    }

    if (typeof input.passphrase === 'string' && input.passphrase.length > 0) {
      record.passphraseEnc = this._encryptSecret(input.passphrase);
    } else if (input.clearPassphrase) {
      record.passphraseEnc = '';
    }

    if (typeof input.privateKey === 'string' && input.privateKey.trim().length > 0) {
      record.privateKeyEnc = this._encryptSecret(input.privateKey);
    } else if (input.clearPrivateKey) {
      record.privateKeyEnc = '';
    }

    if (input.proxy && input.proxy.type && input.proxy.type !== 'none') {
      const prevProxy = prev.proxy || {};
      record.proxy = {
        type: input.proxy.type,
        host: String(input.proxy.host || '127.0.0.1').trim(),
        port: Number(input.proxy.port) || 1080,
        username: String(input.proxy.username || '').trim(),
        passwordEnc: prevProxy.passwordEnc || '',
      };
      if (typeof input.proxy.password === 'string' && input.proxy.password.length > 0) {
        record.proxy.passwordEnc = this._encryptSecret(input.proxy.password);
      } else if (input.proxy.clearPassword) {
        record.proxy.passwordEnc = '';
      }
    }

    if (idx >= 0) {
      data.servers[idx] = record;
    } else {
      data.servers.push(record);
    }
    if (record.group && !data.groups.includes(record.group)) {
      data.groups.push(record.group);
    }
    this._persist();
    return this._toPublicServer(record);
  }

  deleteServer(id) {
    const data = this._loadRaw();
    const before = data.servers.length;
    data.servers = data.servers.filter((s) => s.id !== id);
    if (data.servers.length === before) return false;
    this._persist();
    return true;
  }

  listGroups() {
    const data = this._loadRaw();
    const set = new Set(data.groups);
    for (const s of data.servers) {
      if (s.group) set.add(s.group);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }

  listSnippets() {
    return this._loadRaw().snippets.slice();
  }

  saveSnippet(snippet) {
    const data = this._loadRaw();
    const id = snippet.id || crypto.randomUUID();
    const idx = data.snippets.findIndex((s) => s.id === id);
    const rec = {
      id,
      title: String(snippet.title || 'Snippet').trim(),
      command: String(snippet.command || ''),
      category: String(snippet.category || '').trim(),
    };
    if (idx >= 0) data.snippets[idx] = rec;
    else data.snippets.push(rec);
    this._persist();
    return rec;
  }

  deleteSnippet(id) {
    const data = this._loadRaw();
    const before = data.snippets.length;
    data.snippets = data.snippets.filter((s) => s.id !== id);
    if (data.snippets.length === before) return false;
    this._persist();
    return true;
  }

  async exportEncryptedBackup(password, extra = {}) {
    const { encryptWithPassword } = require('./backupCrypto');
    const data = this._loadRaw();
    const decryptedServers = data.servers.map((s) => {
      const withSecrets = this.getServerWithSecrets(s.id);
      return {
        ...this._toPublicServer(s),
        password: withSecrets.secrets.password,
        passphrase: withSecrets.secrets.passphrase,
        privateKey: withSecrets.secrets.privateKey,
        proxy: s.proxy
          ? {
              type: s.proxy.type,
              host: s.proxy.host,
              port: s.proxy.port,
              username: s.proxy.username,
              password: withSecrets.secrets.proxyPassword,
            }
          : null,
      };
    });
    return encryptWithPassword(
      {
        exportedAt: new Date().toISOString(),
        groups: data.groups,
        servers: decryptedServers,
        snippets: data.snippets,
        knownHosts: extra.knownHosts || [],
      },
      password
    );
  }

  async importEncryptedBackup(envelope, password) {
    const { decryptWithPassword } = require('./backupCrypto');
    const payload = await decryptWithPassword(envelope, password);
    if (!payload || !Array.isArray(payload.servers)) {
      throw new Error('INVALID_BACKUP_PAYLOAD');
    }
    let imported = 0;
    for (const srv of payload.servers) {
      this.saveServer(srv);
      imported++;
    }
    if (Array.isArray(payload.snippets)) {
      for (const sn of payload.snippets) {
        this.saveSnippet(sn);
      }
    }
    return { ok: true, imported };
  }

  loadUiPrefs() {
    const fp = this._uiPrefsPath();
    if (!fs.existsSync(fp)) return { lang: 'fa' };
    try {
      const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
      return { lang: parsed && parsed.lang === 'en' ? 'en' : 'fa' };
    } catch (_) {
      return { lang: 'fa' };
    }
  }

  saveUiPrefs(prefs) {
    const fp = this._uiPrefsPath();
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    const next = { ...this.loadUiPrefs(), ...(prefs || {}) };
    if (next.lang !== 'en') next.lang = 'fa';
    fs.writeFileSync(fp, JSON.stringify(next, null, 2), 'utf8');
    return next;
  }
}

module.exports = {
  ServerStore,
  ENC_PREFIX,
  isEncryptedValue,
};
