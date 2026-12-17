'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_TTL_MS = 15 * 60 * 1000;
const KEY_HEADER_RE = /-----BEGIN\s+(?:OPENSSH|RSA|EC|DSA|ENCRYPTED)?\s*PRIVATE KEY-----/;

class SshKeyVault {
  constructor(options = {}) {
    this._ttlMs = Number(options.ttlMs) || DEFAULT_TTL_MS;
    this._keys = new Map();
  }

  _pruneExpired() {
    const now = Date.now();
    for (const [token, entry] of this._keys.entries()) {
      if (entry.expiresAt <= now) {
        if (entry.privateKeyBuf) entry.privateKeyBuf.fill(0);
        this._keys.delete(token);
      }
    }
  }

  stageKey({ name, filePath = null, privateKey, ttlMs }) {
    this._pruneExpired();
    const raw = Buffer.isBuffer(privateKey)
      ? Buffer.from(privateKey)
      : Buffer.from(String(privateKey || ''), 'utf8');
    if (!KEY_HEADER_RE.test(raw.toString('utf8', 0, Math.min(raw.length, 128)))) {
      raw.fill(0);
      throw new Error('INVALID_PRIVATE_KEY');
    }
    const token = crypto.randomBytes(16).toString('hex');
    const ttl = Number(ttlMs) || this._ttlMs;
    const expiresAt = Date.now() + ttl;
    const keyName = name || (filePath ? path.basename(filePath) : 'staged-key');
    this._keys.set(token, {
      token,
      name: keyName,
      filePath: filePath || null,
      privateKeyBuf: raw,
      expiresAt,
    });
    return { token, name: keyName, path: filePath || null, expiresAt };
  }

  stageKeyFromFile(filePath, ttlMs) {
    const resolved = path.resolve(String(filePath || ''));
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) throw new Error('KEY_NOT_A_FILE');
    if (stat.size > 64 * 1024) throw new Error('KEY_FILE_TOO_LARGE');
    const content = fs.readFileSync(resolved);
    return this.stageKey({ name: path.basename(resolved), filePath: resolved, privateKey: content, ttlMs });
  }

  // Non-consuming peek so failed connection tests or validation do not discard the staged key.
  getStagedKey(token) {
    this._pruneExpired();
    const entry = this._keys.get(String(token || ''));
    if (!entry) return null;
    entry.expiresAt = Date.now() + this._ttlMs;
    return {
      token: entry.token,
      name: entry.name,
      filePath: entry.filePath,
      privateKey: entry.privateKeyBuf.toString('utf8'),
      expiresAt: entry.expiresAt,
    };
  }

  consumeStagedKey(token) {
    const entry = this.getStagedKey(token);
    if (!entry) return null;
    this.clearStagedKey(token);
    return entry;
  }

  clearStagedKey(token) {
    const entry = this._keys.get(String(token || ''));
    if (!entry) return false;
    if (entry.privateKeyBuf) entry.privateKeyBuf.fill(0);
    this._keys.delete(String(token || ''));
    return true;
  }

  clearAll() {
    for (const entry of this._keys.values()) {
      if (entry.privateKeyBuf) entry.privateKeyBuf.fill(0);
    }
    this._keys.clear();
  }

  discoverLocalKeys(sshDir = path.join(os.homedir(), '.ssh')) {
    if (!fs.existsSync(sshDir)) return [];
    let entries;
    try {
      entries = fs.readdirSync(sshDir, { withFileTypes: true });
    } catch (_) {
      return [];
    }
    const found = [];
    for (const ent of entries) {
      if (!ent.isFile()) continue;
      if (ent.name.endsWith('.pub') || ent.name === 'known_hosts' || ent.name === 'config' || ent.name === 'authorized_keys') {
        continue;
      }
      const full = path.join(sshDir, ent.name);
      try {
        const st = fs.statSync(full);
        if (!st.isFile() || st.size === 0 || st.size > 64 * 1024) continue;
        const head = fs.readFileSync(full).toString('utf8', 0, 128);
        if (!KEY_HEADER_RE.test(head)) continue;
        found.push({
          name: ent.name,
          path: full,
          size: st.size,
        });
      } catch (_) {
        // unreadable entry
      }
    }
    return found.sort((a, b) => a.name.localeCompare(b.name));
  }
}

module.exports = {
  SshKeyVault,
  KEY_HEADER_RE,
};
