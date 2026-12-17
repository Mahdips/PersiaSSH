'use strict';

const fs = require('fs');
const path = require('path');
const { ipcMain, dialog, shell } = require('electron');
const {
  statRemote,
  readdirRemote,
  downloadFile,
  uploadFile,
  uploadRecursive,
  resolveDownloadsDir,
  formatSftpError,
} = require('./sftp');

function registerIpcHandlers({
  store,
  hostKeyStore,
  keyVault,
  sessionManager,
  tunnelManager,
  remoteEditManager,
  transferQueue,
  openSftpWindow,
  getMainWindow,
  getSftpWindows,
  getLang,
}) {
  const handlers = [];

  function handle(channel, fn) {
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, async (event, ...args) => fn(event, ...args));
    handlers.push(channel);
  }

  function broadcastToSftp(channel, payload) {
    for (const win of getSftpWindows().values()) {
      if (win && !win.isDestroyed()) {
        win.webContents.send(channel, payload);
      }
    }
  }

  transferQueue.on('updated', (items) => {
    broadcastToSftp('sftp:transfers-updated', items);
  });

  tunnelManager.on('tunnel-stats', (payload) => {
    const main = getMainWindow();
    if (main && !main.isDestroyed()) {
      main.webContents.send('tunnels:stats', payload);
    }
  });

  // --- App & Preferences ---
  handle('app:storage-status', () => store.getStorageStatus());
  handle('app:setup-master-password', (_e, password) => store.setupMasterPassword(password));
  handle('app:unlock-master-password', (_e, password) => store.unlockWithMasterPassword(password));
  handle('app:get-ui-prefs', () => store.loadUiPrefs());
  handle('app:set-ui-prefs', (_e, prefs) => store.saveUiPrefs(prefs));
  handle('app:get-downloads-dir', () => resolveDownloadsDir());

  // --- Servers, Groups, Snippets ---
  handle('servers:list', () => store.listServers());
  handle('servers:save', (_e, data) => store.saveServer(data));
  handle('servers:delete', (_e, id) => store.deleteServer(id));
  handle('groups:list', () => store.listGroups());
  handle('snippets:list', () => store.listSnippets());
  handle('snippets:save', (_e, snippet) => store.saveSnippet(snippet));
  handle('snippets:delete', (_e, id) => store.deleteSnippet(id));

  // --- Encrypted Backup ---
  handle('backup:export', async () => {
    const res = await dialog.showSaveDialog(getMainWindow(), {
      title: getLang() === 'en' ? 'Export Encrypted Backup' : 'ذخیره پشتیبان رمزنگاری‌شده',
      defaultPath: 'persiassh-backup.json',
      filters: [{ name: 'PersiaSSH Backup', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return { cancelled: true };
    return { cancelled: false, filePath: res.filePath };
  });

  handle('backup:write', async (_e, { filePath, password }) => {
    const envelope = await store.exportEncryptedBackup(password, {
      knownHosts: hostKeyStore.list(),
    });
    fs.writeFileSync(filePath, JSON.stringify(envelope, null, 2), 'utf8');
    return { ok: true, filePath };
  });

  handle('backup:pick-import', async () => {
    const res = await dialog.showOpenDialog(getMainWindow(), {
      title: getLang() === 'en' ? 'Import Encrypted Backup' : 'بازیابی پشتیبان رمزنگاری‌شده',
      properties: ['openFile'],
      filters: [{ name: 'PersiaSSH Backup', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePaths[0]) return { cancelled: true };
    const raw = fs.readFileSync(res.filePaths[0], 'utf8');
    return { cancelled: false, envelope: JSON.parse(raw) };
  });

  handle('backup:import', (_e, { envelope, password }) =>
    store.importEncryptedBackup(envelope, password)
  );

  // --- SSH Key Vault & Dialogs ---
  handle('keys:pick-file', async () => {
    const res = await dialog.showOpenDialog(getMainWindow(), {
      title: getLang() === 'en' ? 'Select SSH Private Key' : 'انتخاب کلید خصوصی SSH',
      properties: ['openFile', 'showHiddenFiles'],
    });
    if (res.canceled || !res.filePaths[0]) return { cancelled: true };
    const staged = keyVault.stageKeyFromFile(res.filePaths[0]);
    return { cancelled: false, ...staged };
  });

  handle('keys:discover', () => keyVault.discoverLocalKeys());
  handle('keys:stage-local', (_e, filePath) => keyVault.stageKeyFromFile(filePath));
  handle('keys:clear-staged', (_e, token) => keyVault.clearStagedKey(token));

  // --- Host Keys (TOFU) ---
  handle('hostkeys:list', () => hostKeyStore.list());
  handle('hostkeys:remove', (_e, { host, port }) => hostKeyStore.remove(host, port));

  // --- SSH Sessions ---
  handle('ssh:connect', async (event, { sessionId, serverId, cols = 80, rows = 24 }) => {
    const record = store.getServerWithSecrets(serverId);
    if (!record) throw new Error('SERVER_NOT_FOUND');
    const stagedKey = record.server.keyToken ? keyVault.getStagedKey(record.server.keyToken) : null;
    const result = await sessionManager.connect({
      sessionId,
      server: record.server,
      secrets: record.secrets,
      stagedKey,
      cols,
      rows,
    });
    return result;
  });

  handle('ssh:disconnect', (_e, sessionId) => sessionManager.disconnect(sessionId));
  handle('ssh:write', (_e, { sessionId, data }) => sessionManager.write(sessionId, data));
  handle('ssh:resize', (_e, { sessionId, cols, rows }) => sessionManager.resize(sessionId, cols, rows));
  handle('ssh:list', () => sessionManager.listSessions());

  // --- Tunnels ---
  handle('tunnels:stats', (_e, sessionId) => tunnelManager.getStats(sessionId));

  // --- SFTP Operations ---
  handle('sftp:open-window', (_e, { sessionId, serverName }) => {
    const win = openSftpWindow({ sessionId, serverName, lang: getLang() });
    return { ok: true, windowId: win.id };
  });

  handle('sftp:home', async (_e, sessionId) => {
    const sftp = await sessionManager.getSftp(sessionId);
    return new Promise((resolve, reject) => {
      sftp.realpath('.', (err, abs) => {
        if (err) return reject(new Error(formatSftpError(err, getLang())));
        resolve(abs || '/');
      });
    });
  });

  handle('sftp:list', async (_e, { sessionId, remotePath }) => {
    const sftp = await sessionManager.getSftp(sessionId);
    try {
      const list = await readdirRemote(sftp, remotePath || '.');
      return list.map((item) => ({
        name: item.filename,
        size: item.attrs.size,
        mtime: item.attrs.mtime,
        mode: item.attrs.mode,
        isDir: Boolean(item.attrs.mode & 0o040000),
        isSymlink: Boolean(item.attrs.mode & 0o120000),
      }));
    } catch (err) {
      throw new Error(formatSftpError(err, getLang()));
    }
  });

  handle('sftp:mkdir', async (_e, { sessionId, remotePath }) => {
    const sftp = await sessionManager.getSftp(sessionId);
    return new Promise((resolve, reject) => {
      sftp.mkdir(remotePath, (err) =>
        err ? reject(new Error(formatSftpError(err, getLang()))) : resolve({ ok: true })
      );
    });
  });

  handle('sftp:rename', async (_e, { sessionId, oldPath, newPath }) => {
    const sftp = await sessionManager.getSftp(sessionId);
    return new Promise((resolve, reject) => {
      sftp.rename(oldPath, newPath, (err) =>
        err ? reject(new Error(formatSftpError(err, getLang()))) : resolve({ ok: true })
      );
    });
  });

  handle('sftp:delete', async (_e, { sessionId, remotePath, isDir }) => {
    const sftp = await sessionManager.getSftp(sessionId);
    if (!isDir) {
      return new Promise((resolve, reject) => {
        sftp.unlink(remotePath, (err) =>
          err ? reject(new Error(formatSftpError(err, getLang()))) : resolve({ ok: true })
        );
      });
    }
    // Recursive directory delete
    const removeDirRecursive = async (dir) => {
      const entries = await readdirRemote(sftp, dir);
      for (const ent of entries) {
        const child = path.posix.join(dir, ent.filename);
        if (ent.attrs.mode & 0o040000) await removeDirRecursive(child);
        else {
          await new Promise((res, rej) => sftp.unlink(child, (e) => (e ? rej(e) : res())));
        }
      }
      await new Promise((res, rej) => sftp.rmdir(dir, (e) => (e ? rej(e) : res())));
    };
    await removeDirRecursive(remotePath);
    return { ok: true };
  });

  handle('sftp:download', async (_e, { sessionId, remotePath, localDir, resume = false }) => {
    const sftp = await sessionManager.getSftp(sessionId);
    const destDir = localDir || resolveDownloadsDir();
    fs.mkdirSync(destDir, { recursive: true });
    const localPath = path.join(destDir, path.posix.basename(remotePath));
    return transferQueue.enqueue({
      type: 'download',
      label: path.posix.basename(remotePath),
      remotePath,
      localPath,
      runner: (ctx) => downloadFile(sftp, remotePath, localPath, { ...ctx, resume }),
    });
  });

  handle('sftp:upload-paths', async (_e, { sessionId, remoteDir, localPaths }) => {
    const sftp = await sessionManager.getSftp(sessionId);
    const queued = [];
    for (const lp of localPaths || []) {
      if (!fs.existsSync(lp)) continue;
      const st = fs.statSync(lp);
      const base = path.basename(lp);
      const rPath = path.posix.join(remoteDir, base);
      if (st.isDirectory()) {
        const item = transferQueue.enqueue({
          type: 'upload',
          label: `${base}/`,
          remotePath: rPath,
          localPath: lp,
          runner: (ctx) => uploadRecursive(sftp, lp, rPath, ctx),
        });
        queued.push(item);
      } else {
        const item = transferQueue.enqueue({
          type: 'upload',
          label: base,
          remotePath: rPath,
          localPath: lp,
          size: st.size,
          runner: (ctx) => uploadFile(sftp, lp, rPath, ctx),
        });
        queued.push(item);
      }
    }
    return queued;
  });

  handle('sftp:pick-upload', async (_e, { sessionId, remoteDir }) => {
    const res = await dialog.showOpenDialog({
      title: getLang() === 'en' ? 'Select Files to Upload' : 'انتخاب فایل برای آپلود',
      properties: ['openFile', 'multiSelections', 'showHiddenFiles'],
    });
    if (res.canceled || !res.filePaths.length) return [];
    const sftp = await sessionManager.getSftp(sessionId);
    const queued = [];
    for (const lp of res.filePaths) {
      const st = fs.statSync(lp);
      const base = path.basename(lp);
      const rPath = path.posix.join(remoteDir, base);
      queued.push(
        transferQueue.enqueue({
          type: 'upload',
          label: base,
          remotePath: rPath,
          localPath: lp,
          size: st.size,
          runner: (ctx) => uploadFile(sftp, lp, rPath, ctx),
        })
      );
    }
    return queued;
  });

  handle('sftp:transfer-cancel', (_e, id) => transferQueue.cancel(id));
  handle('sftp:transfer-retry', (_e, id) => transferQueue.retry(id));
  handle('sftp:transfer-list', () => transferQueue.list());

  // --- Remote Edit (conflict-safe mtime + SHA-256) ---
  handle('sftp:edit-remote', async (_e, { sessionId, remotePath }) => {
    const sftp = await sessionManager.getSftp(sessionId);
    const stats = await statRemote(sftp, remotePath);
    if (stats.size > 10 * 1024 * 1024) {
      throw new Error('FILE_TOO_LARGE_FOR_EDITOR');
    }
    const chunks = [];
    await new Promise((resolve, reject) => {
      const rs = sftp.createReadStream(remotePath);
      rs.on('data', (c) => chunks.push(c));
      rs.on('error', reject);
      rs.on('end', resolve);
    });
    const entry = await remoteEditManager.stageForEdit(
      sessionId,
      remotePath,
      Buffer.concat(chunks),
      stats.mtime
    );
    const openErr = await shell.openPath(entry.localPath);
    return { ok: true, editId: entry.editId, localPath: entry.localPath, openErr: openErr || null };
  });

  handle('sftp:check-remote-edit', async (_e, editId) => {
    const info = await remoteEditManager.inspectForUpload(editId);
    const match = /^session-([^-]+)-/.exec(path.basename(path.dirname(info.localPath)));
    const sessionId = info.sessionId;
    const sftp = await sessionManager.getSftp(sessionId);
    const remoteStats = await statRemote(sftp, info.remotePath);
    const remoteChanged = Number(remoteStats.mtime) !== Number(info.baselineMtime);
    return {
      editId,
      localChanged: info.changed,
      remoteChanged,
      remoteMtime: remoteStats.mtime,
      baselineMtime: info.baselineMtime,
    };
  });

  handle('sftp:upload-remote-edit', async (_e, { editId, force = false }) => {
    const info = await remoteEditManager.inspectForUpload(editId);
    const sftp = await sessionManager.getSftp(info.sessionId);
    const remoteStats = await statRemote(sftp, info.remotePath);
    if (!force && Number(remoteStats.mtime) !== Number(info.baselineMtime)) {
      return { ok: false, conflict: true, remoteMtime: remoteStats.mtime, baselineMtime: info.baselineMtime };
    }
    await uploadFile(sftp, info.localPath, info.remotePath);
    const updated = await statRemote(sftp, info.remotePath);
    remoteEditManager.updateBaseline(editId, updated.mtime, info.currentHash);
    return { ok: true, conflict: false, mtime: updated.mtime };
  });

  // Forward ssh session events to main window
  sessionManager.on('data', ({ sessionId, data }) => {
    const main = getMainWindow();
    if (main && !main.isDestroyed()) {
      main.webContents.send('ssh:data', { sessionId, data });
    }
  });

  sessionManager.on('closed', ({ sessionId, code, signal }) => {
    const main = getMainWindow();
    if (main && !main.isDestroyed()) {
      main.webContents.send('ssh:closed', { sessionId, code, signal });
    }
  });

  sessionManager.on('error', ({ sessionId, error }) => {
    const main = getMainWindow();
    if (main && !main.isDestroyed()) {
      main.webContents.send('ssh:error', { sessionId, error });
    }
  });

  return () => {
    for (const ch of handlers) {
      ipcMain.removeHandler(ch);
    }
  };
}

module.exports = {
  registerIpcHandlers,
};
