'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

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

function computeSha256Fingerprint(keyBuf) {
  const buf = Buffer.isBuffer(keyBuf) ? keyBuf : Buffer.from(String(keyBuf || ''));
  const b64 = crypto.createHash('sha256').update(buf).digest('base64').replace(/=+$/g, '');
  return `SHA256:${b64}`;
}

class HostKeyStore {
  constructor(options = {}) {
    this._customDir = options.dataDir || null;
  }

  _filePath() {
    const dir = this._customDir || defaultDataDir();
    return path.join(dir, 'known_hosts.json');
  }

  _backupCorrupt(filePath) {
    try {
      if (fs.existsSync(filePath)) {
        const backup = `${filePath}.corrupt.${Date.now()}.bak`;
        fs.copyFileSync(filePath, backup);
      }
    } catch (_) {
      // ignore backup error
    }
  }

  _load() {
    const fp = this._filePath();
    if (!fs.existsSync(fp)) return { version: 1, hosts: {} };
    try {
      const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
      if (parsed && typeof parsed.hosts === 'object' && !Array.isArray(parsed.hosts)) {
        return parsed;
      }
      this._backupCorrupt(fp);
    } catch (_) {
      this._backupCorrupt(fp);
    }
    return { version: 1, hosts: {} };
  }

  _save(data) {
    const fp = this._filePath();
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    const tmp = `${fp}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, fp);
  }

  static hostId(host, port = 22) {
    return `${String(host || '').trim().toLowerCase()}:${Number(port) || 22}`;
  }

  check(host, port, keyBuf, keyType = 'unknown') {
    const data = this._load();
    const id = HostKeyStore.hostId(host, port);
    const fingerprint = computeSha256Fingerprint(keyBuf);
    const existing = data.hosts[id];
    if (!existing) {
      return { status: 'unknown', hostId: id, fingerprint, keyType, storedFingerprint: null };
    }
    if (existing.fingerprint === fingerprint) {
      return {
        status: 'match',
        hostId: id,
        fingerprint,
        keyType: existing.keyType || keyType,
        storedFingerprint: existing.fingerprint,
      };
    }
    return {
      status: 'changed',
      hostId: id,
      fingerprint,
      keyType,
      storedFingerprint: existing.fingerprint,
      storedKeyType: existing.keyType || 'unknown',
      firstSeen: existing.trustedAt || null,
    };
  }

  trust(host, port, keyBuf, keyType = 'unknown') {
    const data = this._load();
    const id = HostKeyStore.hostId(host, port);
    const fingerprint = computeSha256Fingerprint(keyBuf);
    const now = new Date().toISOString();
    const prev = data.hosts[id];
    data.hosts[id] = {
      host: String(host || '').trim(),
      port: Number(port) || 22,
      keyType: String(keyType || 'unknown'),
      fingerprint,
      trustedAt: prev ? prev.trustedAt : now,
      updatedAt: now,
    };
    this._save(data);
    return data.hosts[id];
  }

  remove(host, port) {
    const data = this._load();
    const id = HostKeyStore.hostId(host, port);
    if (!data.hosts[id]) return false;
    delete data.hosts[id];
    this._save(data);
    return true;
  }

  list() {
    const data = this._load();
    return Object.entries(data.hosts).map(([id, entry]) => ({ id, ...entry }));
  }
}

function createHostKeyVerifier({ host, port, store, promptHandler, timeoutMs = 60000 }) {
  return (keyBuf, keyType = 'unknown') => {
    const res = store.check(host, port, keyBuf, keyType);
    if (res.status === 'match') return true;
    if (typeof promptHandler !== 'function') {
      return false;
    }
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      }, timeoutMs);

      Promise.resolve(
        promptHandler({
          host,
          port: Number(port) || 22,
          keyType: res.keyType || keyType || 'unknown',
          fingerprint: res.fingerprint,
          status: res.status,
          storedFingerprint: res.storedFingerprint || null,
          storedKeyType: res.storedKeyType || null,
        })
      )
        .then((decision) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (decision === 'trust-save') {
            store.trust(host, port, keyBuf, keyType);
            resolve(true);
          } else if (decision === 'allow-once') {
            resolve(true);
          } else {
            resolve(false);
          }
        })
        .catch(() => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(false);
        });
    });
  };
}

module.exports = {
  HostKeyStore,
  computeSha256Fingerprint,
  createHostKeyVerifier,
};
