'use strict';

const PREFERRED_ALGORITHMS = Object.freeze({
  kex: [
    'curve25519-sha256',
    'curve25519-sha256@libssh.org',
    'ecdh-sha2-nistp256',
    'ecdh-sha2-nistp384',
    'ecdh-sha2-nistp521',
    'diffie-hellman-group-exchange-sha256',
    'diffie-hellman-group14-sha256',
    'diffie-hellman-group14-sha1',
  ],
  serverHostKey: [
    'ssh-ed25519',
    'ecdsa-sha2-nistp256',
    'ecdsa-sha2-nistp384',
    'ecdsa-sha2-nistp521',
    'rsa-sha2-512',
    'rsa-sha2-256',
    'ssh-rsa',
  ],
  cipher: [
    'chacha20-poly1305@openssh.com',
    'aes256-gcm@openssh.com',
    'aes128-gcm@openssh.com',
    'aes256-ctr',
    'aes192-ctr',
    'aes128-ctr',
  ],
  hmac: [
    'hmac-sha2-512-etm@openssh.com',
    'hmac-sha2-256-etm@openssh.com',
    'hmac-sha2-512',
    'hmac-sha2-256',
  ],
});

function getRuntimeSupportedMap() {
  try {
    const constants = require('ssh2/lib/protocol/constants');
    return {
      kex: constants.SUPPORTED_KEX,
      serverHostKey: constants.SUPPORTED_SERVER_HOST_KEY,
      cipher: constants.SUPPORTED_CIPHER,
      hmac: constants.SUPPORTED_MAC,
    };
  } catch (_) {
    return null;
  }
}

function buildSupportedAlgorithms(preferred = PREFERRED_ALGORITHMS, supported = getRuntimeSupportedMap()) {
  const out = {};
  for (const key of ['kex', 'serverHostKey', 'cipher', 'hmac']) {
    const want = Array.isArray(preferred[key]) ? preferred[key] : [];
    const avail = supported && Array.isArray(supported[key]) ? new Set(supported[key]) : null;
    const filtered = avail ? want.filter((alg) => avail.has(alg)) : want.slice();
    out[key] = filtered.length > 0 ? filtered : (avail ? Array.from(avail) : want.slice());
  }
  return out;
}

const MODERN_ALGORITHMS = Object.freeze(buildSupportedAlgorithms());

function buildAuthOptions({ server, secrets = {}, stagedKey = null, algorithms = MODERN_ALGORITHMS }) {
  const opts = {
    host: server.host,
    port: Number(server.port) || 22,
    username: server.username,
    readyTimeout: Number(server.readyTimeout) || 20000,
    keepaliveInterval: Number(server.keepaliveInterval) || 15000,
    keepaliveCountMax: 3,
    algorithms: {
      kex: algorithms.kex.slice(),
      serverHostKey: algorithms.serverHostKey.slice(),
      cipher: algorithms.cipher.slice(),
      hmac: algorithms.hmac.slice(),
    },
  };

  if (stagedKey && stagedKey.privateKey) {
    opts.privateKey = stagedKey.privateKey;
    if (secrets.passphrase) opts.passphrase = secrets.passphrase;
  } else if (secrets.privateKey) {
    opts.privateKey = secrets.privateKey;
    if (secrets.passphrase) opts.passphrase = secrets.passphrase;
  }

  if (secrets.password) {
    opts.password = secrets.password;
    opts.tryKeyboard = true;
  } else if (!opts.privateKey) {
    opts.tryKeyboard = true;
  }

  return opts;
}

module.exports = {
  PREFERRED_ALGORITHMS,
  MODERN_ALGORITHMS,
  buildSupportedAlgorithms,
  buildAuthOptions,
};
