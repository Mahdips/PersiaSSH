'use strict';

/**
 * Real Electron Smoke Test Harness (launched via `xvfb-run` or on desktop):
 * Boots PersiaSSH with an isolated temporary userData directory,
 * verifies zero console errors / zero CSP violations, handles Master Password setup
 * when safeStorage reports basic_text, saves a dummy server via preload IPC,
 * and renders real screenshots into docs/assets/ when CAPTURE_SHOTS=1.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');

const ROOT = path.resolve(__dirname, '..');
const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'persiassh-smoke-'));
app.setPath('userData', tmpProfile);

require(path.join(ROOT, 'src', 'main.js'));

const errors = [];

async function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function captureWindow(win, outPath) {
  const img = await win.webContents.capturePage();
  fs.writeFileSync(outPath, img.toPNG());
}

app.whenReady().then(async () => {
  try {
    // Wait for main window to finish loading
    let win = null;
    for (let i = 0; i < 40; i++) {
      win = BrowserWindow.getAllWindows()[0];
      if (win && !win.webContents.isLoading()) break;
      await wait(150);
    }
    if (!win) throw new Error('MainWindow never opened');

    win.webContents.on('console-message', (ev) => {
      const msg = typeof ev === 'object' && ev !== null ? ev.message : arguments[2];
      const lvl = typeof ev === 'object' && ev !== null ? ev.level : arguments[1];
      if (lvl === 'error' || lvl >= 3) {
        errors.push(`console.error: ${msg}`);
        console.error('[renderer console.error]', msg);
      }
    });

    async function evalJs(label, code) {
      try {
        return await win.webContents.executeJavaScript(code);
      } catch (e) {
        throw new Error(`evalJs(${label}) failed: ${e.message}`);
      }
    }

    await wait(800);

    // 1. Handle Master Password setup if Linux safeStorage reported basic_text
    const masterOpen = await evalJs('check-master-open',
      `document.getElementById('modal-master').classList.contains('open')`
    );
    if (masterOpen) {
      await evalJs('submit-master-setup', `
        document.getElementById('mp-input').value = 'SmokePass123!';
        document.getElementById('mp-submit').click();
      `);
      await wait(700);
    }

    // 2. Seed 3 dummy RFC 5737 servers via real preload IPC (never connects!)
    const seeded = [
      { name: 'Production EU', group: 'Production', host: '192.0.2.10', port: 22, username: 'deploy' },
      { name: 'Staging Edge', group: 'Production', host: '198.51.100.24', port: 2222, username: 'ops' },
      { name: 'Backup Storage', group: 'Internal', host: '203.0.113.50', port: 22, username: 'admin' },
    ];
    for (const srv of seeded) {
      await evalJs(`seed-${srv.name}`, `window.persiassh.servers.save(${JSON.stringify(srv)})`);
    }
    // Reload window to verify clean startup & unlock flow + real server list render
    const reloaded = new Promise((r) => win.webContents.once('did-finish-load', r));
    win.webContents.reload();
    await reloaded;
    await wait(450);
    const unlockOpen = await evalJs('check-unlock-open',
      `document.getElementById('modal-master').classList.contains('open')`
    );
    if (unlockOpen) {
      await evalJs('submit-unlock', `
        document.getElementById('mp-input').value = 'SmokePass123!';
        document.getElementById('mp-submit').click();
      `);
      await wait(500);
    }
    const cardCount = await evalJs('count-cards', `document.querySelectorAll('.server-card').length`);
    if (cardCount !== 3) throw new Error(`Expected 3 seeded server cards after reload+unlock, got ${cardCount}`);

    // 3. Verify logo images loaded cleanly with naturalWidth > 0
    const logoCheck = await evalJs('logo-check', `(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      return imgs.map((i) => ({ src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0, w: i.naturalWidth }));
    })()`);
    if (!logoCheck.length || logoCheck.some((x) => !x.ok)) {
      throw new Error(`Logo failed to load: ${JSON.stringify(logoCheck)}`);
    }

    // 4. Verify zero innerHTML usage in renderer scripts
    const mainJsSrc = fs.readFileSync(path.join(ROOT, 'renderer', 'js', 'main.js'), 'utf8');
    if (/\.innerHTML\s*=/.test(mainJsSrc)) {
      throw new Error('renderer/js/main.js must not assign innerHTML');
    }

    // 5. Verify i18n RTL default & 8 themes
    const dirInit = await evalJs('dir-init', `document.documentElement.dir`);
    if (dirInit !== 'rtl') throw new Error(`Expected initial dir=rtl, got ${dirInit}`);
    const themeCount = await evalJs('theme-count', `document.querySelectorAll('#s-theme option').length`);
    if (themeCount !== 8) throw new Error(`Expected 8 themes, got ${themeCount}`);

    // 6. Capture fresh v1.0.0 screenshots when requested
    if (process.env.CAPTURE_SHOTS === '1') {
      const assetsDir = path.join(ROOT, 'docs', 'assets');
      fs.mkdirSync(assetsDir, { recursive: true });
      await captureWindow(win, path.join(assetsDir, 'main-window.png'));
      await evalJs('open-new-server', `document.getElementById('btn-new-server').click();`);
      await wait(200);
      await evalJs('fill-server-form', `
        document.getElementById('f-name').value = 'Production EU';
        document.getElementById('f-group').value = 'Production';
        document.getElementById('f-host').value = '192.0.2.10';
        document.getElementById('f-username').value = 'deploy';
        document.querySelector('#modal-server [data-tab="tunnels"]').click();
        document.getElementById('btn-add-tunnel').click();
      `);
      await wait(250);
      await captureWindow(win, path.join(assetsDir, 'server-modal-tunnels.png'));
      await evalJs('close-server-modal', `document.querySelector('#modal-server [data-close="modal-server"]').click();`);
      await wait(150);
      await evalJs('open-settings', `document.getElementById('btn-settings').click();`);
      await wait(250);
      await captureWindow(win, path.join(assetsDir, 'settings-modal.png'));
    }

    if (errors.length) {
      throw new Error(`Console/runtime errors detected:\n${errors.join('\n')}`);
    }

    console.log('[electron-smoke] PASS — real Electron UI, preload IPC, CSP, logos, i18n, and themes verified');
    fs.rmSync(tmpProfile, { recursive: true, force: true });
    app.exit(0);
  } catch (err) {
    console.error('[electron-smoke] FAIL:', err && err.stack ? err.stack : err);
    try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch (_) {}
    app.exit(1);
  }
});
