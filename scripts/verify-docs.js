'use strict';

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.resolve(__dirname, '..');

function assert(cond, msg) {
  if (!cond) {
    console.error(`[verify-docs] FAIL: ${msg}`);
    process.exit(1);
  }
}

function main() {
  // 1. Validate all YAML files
  const yamls = [
    '.github/workflows/ci.yml',
    '.github/workflows/release.yml',
    '.github/ISSUE_TEMPLATE/bug_report.yml',
    '.github/ISSUE_TEMPLATE/feature_request.yml',
    '.github/ISSUE_TEMPLATE/config.yml',
  ];
  for (const yf of yamls) {
    const full = path.join(ROOT, yf);
    assert(fs.existsSync(full), `missing YAML file: ${yf}`);
    const doc = yaml.load(fs.readFileSync(full, 'utf8'));
    assert(doc && typeof doc === 'object', `invalid YAML: ${yf}`);
  }
  console.log(`[verify-docs] ${yamls.length} YAML files valid`);

  // 2. Validate required community files & license match
  const requiredFiles = [
    'README.md',
    'README.fa.md',
    'LICENSE',
    'CHANGELOG.md',
    'CONTRIBUTING.md',
    'SECURITY.md',
    '.github/PULL_REQUEST_TEMPLATE.md',
    'docs/assets/main-window.png',
    'docs/assets/social-preview.png',
    'build/icons/icon.svg',
    'build/icons/icon.ico',
    'build/icons/256x256.png',
  ];
  for (const rf of requiredFiles) {
    assert(fs.existsSync(path.join(ROOT, rf)), `missing required file: ${rf}`);
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const licenseTxt = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');
  assert(/MIT License/i.test(licenseTxt), 'LICENSE must be MIT');
  assert(pkg.license === 'MIT', 'package.json license must match LICENSE (MIT)');

  // Social preview under 1 MB
  const spSize = fs.statSync(path.join(ROOT, 'docs/assets/social-preview.png')).size;
  assert(spSize > 10000 && spSize < 1024 * 1024, `social-preview.png size invalid: ${spSize}`);

  // 3. Relative links, images, heading hierarchy, and RTL wrapper
  const mdFiles = ['README.md', 'README.fa.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CHANGELOG.md'];
  for (const mf of mdFiles) {
    const txt = fs.readFileSync(path.join(ROOT, mf), 'utf8');
    const re = /!?\[[^\]]*\]\(([^)]+)\)/g;
    let m;
    while ((m = re.exec(txt))) {
      const target = m[1].trim();
      if (/^https?:\/\//i.test(target) || target.startsWith('#')) continue;
      const filePart = target.split('#')[0];
      if (!filePart) continue;
      const resolved = path.resolve(path.dirname(path.join(ROOT, mf)), filePart);
      assert(fs.existsSync(resolved), `broken relative link in ${mf}: ${target}`);
    }

    const lines = txt.split('\n');
    let inFence = false;
    let h1 = 0;
    let prev = 0;
    for (const line of lines) {
      if (line.trim().startsWith('```')) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      const hm = line.match(/^(#{1,6})\s+/);
      if (!hm) continue;
      const lvl = hm[1].length;
      if (lvl === 1) h1++;
      if (prev > 0 && lvl > prev + 1) {
        assert(false, `skipped heading level in ${mf}: h${prev} -> h${lvl} (${line})`);
      }
      prev = lvl;
    }
    assert(h1 === 1, `expected exactly 1 H1 in ${mf}, found ${h1}`);
  }

  const fa = fs.readFileSync(path.join(ROOT, 'README.fa.md'), 'utf8').replace(/\r\n/g, '\n');
  assert(fa.startsWith('<div dir="rtl">\n\n'), 'README.fa.md must start with <div dir="rtl"> + blank line');
  assert(fa.trim().endsWith('</div>'), 'README.fa.md must end with </div>');

  console.log('[verify-docs] ALL documentation, links, headings, RTL, and asset checks passed');
}

main();
