'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(filePath);
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('error', reject);
    rs.on('end', () => resolve(hash.digest('hex')));
  });
}

class RemoteEditManager {
  constructor(options = {}) {
    this._baseDir = options.baseDir || path.join(os.tmpdir(), 'persiassh-edit');
    this._entries = new Map();
  }

  _ensureBaseDir() {
    fs.mkdirSync(this._baseDir, { recursive: true, mode: 0o700 });
    if (process.platform !== 'win32') {
      try {
        fs.chmodSync(this._baseDir, 0o700);
      } catch (_) {
        // ignore chmod error on non-POSIX filesystems
      }
    }
  }

  async stageForEdit(sessionId, remotePath, contentBuf, remoteMtime) {
    this._ensureBaseDir();
    const editId = crypto.randomBytes(8).toString('hex');
    const sessionDir = path.join(this._baseDir, `session-${sessionId}`);
    fs.mkdirSync(sessionDir, { recursive: true, mode: 0o700 });
    if (process.platform !== 'win32') {
      try {
        fs.chmodSync(sessionDir, 0o700);
      } catch (_) {
        // ignore
      }
    }
    const safeBase = path.basename(remotePath).replace(/[^a-zA-Z0-9._-]/g, '_') || 'remote.txt';
    const localPath = path.join(sessionDir, `${editId}-${safeBase}`);
    fs.writeFileSync(localPath, contentBuf, { mode: 0o600 });
    if (process.platform !== 'win32') {
      try {
        fs.chmodSync(localPath, 0o600);
      } catch (_) {
        // ignore
      }
    }

    const hash = await sha256File(localPath);
    const entry = {
      editId,
      sessionId,
      remotePath,
      localPath,
      baselineMtime: Number(remoteMtime) || 0,
      baselineHash: hash,
      createdAt: Date.now(),
    };
    this._entries.set(editId, entry);
    return { ...entry };
  }

  async inspectForUpload(editId) {
    const entry = this._entries.get(editId);
    if (!entry) throw new Error('EDIT_SESSION_NOT_FOUND');
    if (!fs.existsSync(entry.localPath)) throw new Error('LOCAL_TEMP_FILE_MISSING');
    const currentHash = await sha256File(entry.localPath);
    return {
      ...entry,
      currentHash,
      changed: currentHash !== entry.baselineHash,
    };
  }

  updateBaseline(editId, newMtime, newHash) {
    const entry = this._entries.get(editId);
    if (!entry) return false;
    entry.baselineMtime = Number(newMtime) || entry.baselineMtime;
    entry.baselineHash = newHash || entry.baselineHash;
    return true;
  }

  cleanupSession(sessionId) {
    for (const [editId, entry] of this._entries.entries()) {
      if (entry.sessionId === sessionId) {
        try {
          if (fs.existsSync(entry.localPath)) fs.unlinkSync(entry.localPath);
        } catch (_) {}
        this._entries.delete(editId);
      }
    }
    const sessionDir = path.join(this._baseDir, `session-${sessionId}`);
    try {
      if (fs.existsSync(sessionDir)) fs.rmSync(sessionDir, { recursive: true, force: true });
    } catch (_) {}
  }

  cleanupAll() {
    for (const entry of this._entries.values()) {
      try {
        if (fs.existsSync(entry.localPath)) fs.unlinkSync(entry.localPath);
      } catch (_) {}
    }
    this._entries.clear();
    try {
      if (fs.existsSync(this._baseDir)) fs.rmSync(this._baseDir, { recursive: true, force: true });
    } catch (_) {}
  }
}

module.exports = {
  RemoteEditManager,
  sha256File,
};
