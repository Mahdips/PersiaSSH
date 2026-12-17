'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function copyFile(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function syncVendor() {
  const copies = [
    [path.join(ROOT, 'node_modules/@xterm/xterm/lib/xterm.js'), path.join(ROOT, 'renderer/vendor/xterm/xterm.js')],
    [path.join(ROOT, 'node_modules/@xterm/xterm/css/xterm.css'), path.join(ROOT, 'renderer/vendor/xterm/xterm.css')],
    [path.join(ROOT, 'node_modules/@xterm/addon-fit/lib/addon-fit.js'), path.join(ROOT, 'renderer/vendor/addon-fit/addon-fit.js')],
    [path.join(ROOT, 'node_modules/@xterm/addon-search/lib/addon-search.js'), path.join(ROOT, 'renderer/vendor/addon-search/addon-search.js')],
    [path.join(ROOT, 'build/icons/icon.svg'), path.join(ROOT, 'renderer/assets/logo.svg')],
  ];

  let copied = 0;
  let skipped = 0;
  for (const [src, dst] of copies) {
    if (!fs.existsSync(src)) {
      skipped++;
      continue;
    }
    copyFile(src, dst);
    copied++;
  }
  console.log(`[sync-vendor] copied ${copied}, skipped ${skipped}`);
}

syncVendor();
