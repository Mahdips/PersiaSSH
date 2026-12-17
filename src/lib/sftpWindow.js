'use strict';

const fs = require('fs');
const path = require('path');

function resolveWindowIcon(rootDir) {
  const candidates = [
    path.join(rootDir, 'renderer', 'assets', 'logo.svg'),
    path.join(rootDir, 'build', 'icons', '256x256.png'),
    path.join(rootDir, 'build', 'icons', 'icon.svg'),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch (_) {}
  }
  return undefined;
}

function createSftpWindow({ BrowserWindow, rootDir, sessionId, serverName, lang = 'fa' }) {
  const icon = resolveWindowIcon(rootDir);
  const opts = {
    width: 1020,
    height: 680,
    minWidth: 760,
    minHeight: 480,
    title: `SFTP — ${serverName || 'PersiaSSH'}`,
    backgroundColor: '#0b111b',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(rootDir, 'src', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  };
  if (icon) opts.icon = icon;

  const win = new BrowserWindow(opts);
  win.loadFile(path.join(rootDir, 'renderer', 'sftp.html'), {
    query: { sessionId: String(sessionId), lang: lang === 'en' ? 'en' : 'fa' },
  });
  return win;
}

module.exports = {
  createSftpWindow,
  resolveWindowIcon,
};
