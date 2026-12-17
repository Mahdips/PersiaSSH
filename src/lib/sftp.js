'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

function formatSftpError(err, lang = 'fa') {
  const { formatConnectionError } = require('./i18n');
  if (!err) return lang === 'en' ? 'SFTP operation failed' : 'خطا در عملیات SFTP';
  const code = err.code || '';
  const msg = String(err.message || err);
  if (code === 3 || code === 'EACCES' || /permission denied/i.test(msg)) {
    return formatConnectionError({ code: 'EACCES', message: msg }, lang);
  }
  if (code === 2 || code === 'ENOENT' || /no such file/i.test(msg)) {
    return formatConnectionError({ code: 'ENOENT', message: msg }, lang);
  }
  if (/subsystem|sftp/i.test(msg) && /unable|unavailable|closed|refused/i.test(msg)) {
    const { t } = require('./i18n');
    return t(lang, 'sftpUnavailable');
  }
  return msg;
}

function resolveDownloadsDir() {
  try {
    const { app } = require('electron');
    if (app && typeof app.getPath === 'function') {
      const dl = app.getPath('downloads');
      if (dl) return dl;
    }
  } catch (_) {
    // fallback outside Electron
  }
  const home = os.homedir();
  const lower = path.join(home, 'Downloads');
  if (fs.existsSync(lower)) return lower;
  const persian = path.join(home, 'دانلودها');
  if (fs.existsSync(persian)) return persian;
  return lower;
}

function statRemote(sftp, remotePath) {
  return new Promise((resolve, reject) => {
    sftp.stat(remotePath, (err, stats) => {
      if (err) return reject(err);
      resolve(stats);
    });
  });
}

function readdirRemote(sftp, remotePath) {
  return new Promise((resolve, reject) => {
    sftp.readdir(remotePath, (err, list) => {
      if (err) return reject(err);
      resolve(list || []);
    });
  });
}

function downloadFile(sftp, remotePath, localPath, { onProgress, isCancelled, resume = false } = {}) {
  return new Promise((resolve, reject) => {
    sftp.stat(remotePath, (statErr, stats) => {
      if (statErr) return reject(statErr);
      const total = Number(stats.size) || 0;
      let startOffset = 0;
      let flags = 'w';
      if (resume && fs.existsSync(localPath)) {
        const existingSize = fs.statSync(localPath).size;
        if (existingSize > 0 && existingSize < total) {
          startOffset = existingSize;
          flags = 'a';
        }
      }

      const rs = sftp.createReadStream(remotePath, startOffset > 0 ? { start: startOffset } : undefined);
      const ws = fs.createWriteStream(localPath, { flags });
      let transferred = startOffset;
      let settled = false;

      const fail = (err) => {
        if (settled) return;
        settled = true;
        try { rs.destroy(); } catch (_) {}
        try { ws.destroy(); } catch (_) {}
        reject(err);
      };

      rs.on('data', (chunk) => {
        if (isCancelled && isCancelled()) {
          return fail(Object.assign(new Error('CANCELLED'), { code: 'CANCELLED' }));
        }
        transferred += chunk.length;
        if (onProgress) onProgress(transferred, total);
      });

      rs.on('error', fail);
      ws.on('error', fail);
      ws.on('finish', () => {
        if (settled) return;
        settled = true;
        if (onProgress) onProgress(total || transferred, total || transferred);
        resolve({ localPath, remotePath, bytes: transferred });
      });

      rs.pipe(ws);
    });
  });
}

function uploadFile(sftp, localPath, remotePath, { onProgress, isCancelled, resume = false } = {}) {
  return new Promise((resolve, reject) => {
    const total = fs.statSync(localPath).size;
    const rs = fs.createReadStream(localPath);
    const ws = sftp.createWriteStream(remotePath, resume ? { flags: 'a' } : undefined);
    let transferred = 0;
    let settled = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      try { rs.destroy(); } catch (_) {}
      try { ws.destroy(); } catch (_) {}
      reject(err);
    };

    rs.on('data', (chunk) => {
      if (isCancelled && isCancelled()) {
        return fail(Object.assign(new Error('CANCELLED'), { code: 'CANCELLED' }));
      }
      transferred += chunk.length;
      if (onProgress) onProgress(transferred, total);
    });

    rs.on('error', fail);
    ws.on('error', fail);
    ws.on('close', () => {
      if (settled) return;
      settled = true;
      if (onProgress) onProgress(total, total);
      resolve({ localPath, remotePath, bytes: transferred });
    });
    ws.on('error', fail);

    rs.pipe(ws);
  });
}

async function ensureRemoteDir(sftp, remoteDir) {
  const posix = path.posix;
  const parts = remoteDir.split('/').filter(Boolean);
  let cur = remoteDir.startsWith('/') ? '' : '.';
  for (const part of parts) {
    cur = cur === '' ? `/${part}` : posix.join(cur, part);
    try {
      await statRemote(sftp, cur);
    } catch (_) {
      await new Promise((resolve, reject) => {
        sftp.mkdir(cur, (err) => (err ? reject(err) : resolve()));
      });
    }
  }
}

async function uploadRecursive(sftp, localDir, remoteDir, opts = {}) {
  const results = [];
  await ensureRemoteDir(sftp, remoteDir);
  const entries = fs.readdirSync(localDir, { withFileTypes: true });
  for (const ent of entries) {
    if (opts.isCancelled && opts.isCancelled()) {
      throw Object.assign(new Error('CANCELLED'), { code: 'CANCELLED' });
    }
    const lPath = path.join(localDir, ent.name);
    const rPath = path.posix.join(remoteDir, ent.name);
    if (ent.isDirectory()) {
      const sub = await uploadRecursive(sftp, lPath, rPath, opts);
      results.push(...sub);
    } else if (ent.isFile()) {
      results.push(await uploadFile(sftp, lPath, rPath, opts));
    }
  }
  return results;
}

module.exports = {
  formatSftpError,
  resolveDownloadsDir,
  statRemote,
  readdirRemote,
  downloadFile,
  uploadFile,
  ensureRemoteDir,
  uploadRecursive,
};
