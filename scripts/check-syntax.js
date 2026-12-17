'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const DIRS = ['src', 'renderer/js', 'scripts', 'test'];

function collectJs(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) collectJs(full, out);
    else if (ent.isFile() && ent.name.endsWith('.js')) out.push(full);
  }
  return out;
}

function checkSyntax() {
  const files = [];
  for (const d of DIRS) collectJs(path.join(ROOT, d), files);
  let checked = 0;
  for (const file of files) {
    const code = fs.readFileSync(file, 'utf8');
    try {
      new vm.Script(code, { filename: file });
      checked++;
    } catch (err) {
      console.error(`[check-syntax] syntax error in ${path.relative(ROOT, file)}: ${err.message}`);
      process.exit(1);
    }
  }
  console.log(`[check-syntax] ${checked} JS files OK`);
}

checkSyntax();
