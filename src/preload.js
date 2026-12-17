'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

function onChannel(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('persiassh', {
  app: {
    getStorageStatus: () => ipcRenderer.invoke('app:storage-status'),
    setupMasterPassword: (password) => ipcRenderer.invoke('app:setup-master-password', password),
    unlockMasterPassword: (password) => ipcRenderer.invoke('app:unlock-master-password', password),
    getUiPrefs: () => ipcRenderer.invoke('app:get-ui-prefs'),
    setUiPrefs: (prefs) => ipcRenderer.invoke('app:set-ui-prefs', prefs),
    getDownloadsDir: () => ipcRenderer.invoke('app:get-downloads-dir'),
  },
  servers: {
    list: () => ipcRenderer.invoke('servers:list'),
    save: (server) => ipcRenderer.invoke('servers:save', server),
    delete: (id) => ipcRenderer.invoke('servers:delete', id),
    listGroups: () => ipcRenderer.invoke('groups:list'),
  },
  snippets: {
    list: () => ipcRenderer.invoke('snippets:list'),
    save: (snippet) => ipcRenderer.invoke('snippets:save', snippet),
    delete: (id) => ipcRenderer.invoke('snippets:delete', id),
  },
  backup: {
    pickExportPath: () => ipcRenderer.invoke('backup:export'),
    writeBackup: (payload) => ipcRenderer.invoke('backup:write', payload),
    pickImportFile: () => ipcRenderer.invoke('backup:pick-import'),
    importBackup: (payload) => ipcRenderer.invoke('backup:import', payload),
  },
  keys: {
    pickFile: () => ipcRenderer.invoke('keys:pick-file'),
    discover: () => ipcRenderer.invoke('keys:discover'),
    stageLocal: (filePath) => ipcRenderer.invoke('keys:stage-local', filePath),
    clearStaged: (token) => ipcRenderer.invoke('keys:clear-staged', token),
  },
  hostKeys: {
    list: () => ipcRenderer.invoke('hostkeys:list'),
    remove: (target) => ipcRenderer.invoke('hostkeys:remove', target),
  },
  ssh: {
    connect: (opts) => ipcRenderer.invoke('ssh:connect', opts),
    disconnect: (sessionId) => ipcRenderer.invoke('ssh:disconnect', sessionId),
    write: (sessionId, data) => ipcRenderer.invoke('ssh:write', { sessionId, data }),
    resize: (sessionId, cols, rows) => ipcRenderer.invoke('ssh:resize', { sessionId, cols, rows }),
    list: () => ipcRenderer.invoke('ssh:list'),
    onData: (cb) => onChannel('ssh:data', cb),
    onClosed: (cb) => onChannel('ssh:closed', cb),
    onError: (cb) => onChannel('ssh:error', cb),
    onHostKeyPrompt: (cb) => onChannel('ssh:hostkey-prompt', cb),
    respondHostKey: (requestId, decision) =>
      ipcRenderer.invoke('ssh:hostkey-response', { requestId, decision }),
  },
  tunnels: {
    getStats: (sessionId) => ipcRenderer.invoke('tunnels:stats', sessionId),
    onStats: (cb) => onChannel('tunnels:stats', cb),
  },
  sftp: {
    openWindow: (sessionId, serverName) =>
      ipcRenderer.invoke('sftp:open-window', { sessionId, serverName }),
    home: (sessionId) => ipcRenderer.invoke('sftp:home', sessionId),
    list: (sessionId, remotePath) => ipcRenderer.invoke('sftp:list', { sessionId, remotePath }),
    mkdir: (sessionId, remotePath) => ipcRenderer.invoke('sftp:mkdir', { sessionId, remotePath }),
    rename: (sessionId, oldPath, newPath) =>
      ipcRenderer.invoke('sftp:rename', { sessionId, oldPath, newPath }),
    remove: (sessionId, remotePath, isDir) =>
      ipcRenderer.invoke('sftp:delete', { sessionId, remotePath, isDir }),
    download: (sessionId, remotePath, localDir, resume) =>
      ipcRenderer.invoke('sftp:download', { sessionId, remotePath, localDir, resume }),
    pickUpload: (sessionId, remoteDir) =>
      ipcRenderer.invoke('sftp:pick-upload', { sessionId, remoteDir }),
    uploadFiles: (sessionId, remoteDir, files) => {
      const paths = Array.from(files || [])
        .map((f) => {
          try {
            return webUtils.getPathForFile(f);
          } catch (_) {
            return f && f.path ? f.path : null;
          }
        })
        .filter(Boolean);
      return ipcRenderer.invoke('sftp:upload-paths', { sessionId, remoteDir, localPaths: paths });
    },
    cancelTransfer: (id) => ipcRenderer.invoke('sftp:transfer-cancel', id),
    retryTransfer: (id) => ipcRenderer.invoke('sftp:transfer-retry', id),
    listTransfers: () => ipcRenderer.invoke('sftp:transfer-list'),
    onTransfersUpdated: (cb) => onChannel('sftp:transfers-updated', cb),
    editRemote: (sessionId, remotePath) =>
      ipcRenderer.invoke('sftp:edit-remote', { sessionId, remotePath }),
    checkRemoteEdit: (editId) => ipcRenderer.invoke('sftp:check-remote-edit', editId),
    uploadRemoteEdit: (editId, force) =>
      ipcRenderer.invoke('sftp:upload-remote-edit', { editId, force }),
  },
});
