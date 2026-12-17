'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const targetDir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'dist'));
const outName = process.argv[3] || 'SHA256SUMS.txt';
const outFile = path.join(targetDir, outName);

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const rs = fs.createReadStream(filePath);
    rs.on('data', (c) => h.update(c));
    rs.on('error', reject);
    rs.on('end', () => resolve(h.digest('hex')));
  });
}

async function main() {
  if (!fs.existsSync(targetDir)) {
    console.error(`[checksums] directory not found: ${targetDir}`);
    process.exit(1);
  }
  const exts = ['.AppImage', '.deb', '.exe', '.rpm', '.dmg', '.zip'];
  const files = fs
    .readdirSync(targetDir)
    .filter((f) => exts.some((ext) => f.endsWith(ext)))
    .sort();

  if (!files.length) {
    console.log('[checksums] no release artifacts found');
    return;
  }

  const lines = [];
  for (const f of files) {
    const hash = await sha256File(path.join(targetDir, f));
    lines.push(`${hash}  ${f}`);
  }
  fs.writeFileSync(outFile, `${lines.join('\n')}\n`, 'utf8');
  console.log(`[checksums] wrote ${lines.length} entries to ${outFile}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
