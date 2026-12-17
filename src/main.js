'use strict';

const crypto = require('crypto');
const path = require('path');
const { app, BrowserWindow, ipcMain } = require('electron');
const { HostKeyStore } = require('./lib/hostKeys');
const { ServerStore } = require('./lib/store');
const { SshKeyVault } = require('./lib/sshKeys');
const { TunnelManager } = require('./lib/tunnels');
const { RemoteEditManager } = require('./lib/remoteEdit');
const { TransferQueue } = require('./lib/transferQueue');
const { SessionManager } = require('./lib/sessions');
const { createSftpWindow, resolveWindowIcon } = require('./lib/sftpWindow');
const { registerIpcHandlers } = require('./lib/ipc');

const ROOT_DIR = __dirname.endsWith('src') ? path.dirname(__dirname) : __dirname;

let mainWindow = null;
let currentLang = 'fa';
const sftpWindows = new Map();
const pendingHostKeyPrompts = new Map();

const hostKeyStore = new HostKeyStore();
const store = new ServerStore();
const keyVault = new SshKeyVault();
const tunnelManager = new TunnelManager();
const remoteEditManager = new RemoteEditManager();
const transferQueue = new TransferQueue({ concurrency: 2 });

const sessionManager = new SessionManager({
  hostKeyStore,
  tunnelManager,
  remoteEditManager,
  keyVault,
  promptHostKey: (info) =>
    new Promise((resolve) => {
      const win = mainWindow;
      if (!win || win.isDestroyed()) return resolve('reject');
      const requestId = crypto.randomBytes(8).toString('hex');
      const timer = setTimeout(() => {
        if (pendingHostKeyPrompts.has(requestId)) {
          pendingHostKeyPrompts.delete(requestId);
          resolve('reject');
        }
      }, 60000);
      pendingHostKeyPrompts.set(requestId, (decision) => {
        clearTimeout(timer);
        resolve(decision);
      });
      win.webContents.send('ssh:hostkey-prompt', { requestId, ...info });
    }),
});

ipcMain.handle('ssh:hostkey-response', (_event, { requestId, decision }) => {
  const resolver = pendingHostKeyPrompts.get(requestId);
  if (!resolver) return { ok: false };
  pendingHostKeyPrompts.delete(requestId);
  const allowed = decision === 'trust-save' || decision === 'allow-once' ? decision : 'reject';
  resolver(allowed);
  return { ok: true };
});

function createMainWindow() {
  const icon = resolveWindowIcon(ROOT_DIR);
  const opts = {
    width: 1180,
    height: 700,
    minWidth: 840,
    minHeight: 520,
    title: 'PersiaSSH',
    backgroundColor: '#0b111b',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(ROOT_DIR, 'src', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  };
  if (icon) opts.icon = icon;

  mainWindow = new BrowserWindow(opts);
  mainWindow.loadFile(path.join(ROOT_DIR, 'renderer', 'index.html'));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  return mainWindow;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    if (process.platform === 'win32') {
      app.setAppUserModelId('com.mahdi.persiassh');
    }
    currentLang = store.loadUiPrefs().lang;

    registerIpcHandlers({
      store,
      hostKeyStore,
      keyVault,
      sessionManager,
      tunnelManager,
      remoteEditManager,
      transferQueue,
      openSftpWindow: ({ sessionId, serverName, lang }) => {
        const win = createSftpWindow({
          BrowserWindow,
          rootDir: ROOT_DIR,
          sessionId,
          serverName,
          lang,
        });
        sftpWindows.set(win.id, win);
        win.on('closed', () => sftpWindows.delete(win.id));
        return win;
      },
      getMainWindow: () => mainWindow,
      getSftpWindows: () => sftpWindows,
      getLang: () => currentLang,
    });

    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });
}

let cleanedUp = false;
app.on('before-quit', () => {
  if (cleanedUp) return;
  cleanedUp = true;
  for (const resolver of pendingHostKeyPrompts.values()) {
    try { resolver('reject'); } catch (_) {}
  }
  pendingHostKeyPrompts.clear();
  sessionManager.disconnectAll();
  tunnelManager.stopAll().catch(() => {});
  remoteEditManager.cleanupAll();
  keyVault.clearAll();
  for (const win of sftpWindows.values()) {
    try {
      if (win && !win.isDestroyed()) win.destroy();
    } catch (_) {}
  }
  sftpWindows.clear();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
