#!/usr/bin/env node
/**
 * Downloads & extracts the official arknights-character-console v1.0.0 release pack
 * (426 GLB models + 426 WebP portraits + roster.json + CC BY-NC 4.0 license notices)
 * into this repository for local dev (`./local-assets/models` + `./public/console`).
 *
 * Usage:
 *   npm run assets:setup
 *   node scripts/setup-console-assets.mjs --zip /path/to/arknights-character-console-v1.0.0.zip
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RELEASE_URL =
  process.env.CONSOLE_RELEASE_URL ||
  'https://github.com/Douglath/arknights-character-console/releases/download/v1.0.0/arknights-character-console-v1.0.0.zip';

const argZipIdx = process.argv.indexOf('--zip');
const customZip = argZipIdx >= 0 ? process.argv[argZipIdx + 1] : null;

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prts-console-assets-'));
const zipFile = customZip ? path.resolve(customZip) : path.join(tmpDir, 'console-v1.0.0.zip');

try {
  if (!customZip) {
    console.log(`[PRTS] Downloading release pack from:\n  ${RELEASE_URL}`);
    execFileSync('curl', ['-fL', '--retry', '3', '-o', zipFile, RELEASE_URL], { stdio: 'inherit' });
  } else {
    console.log(`[PRTS] Using local zip: ${zipFile}`);
  }

  const extractDir = path.join(tmpDir, 'extracted');
  fs.mkdirSync(extractDir, { recursive: true });
  console.log('[PRTS] Extracting archive...');
  execFileSync(
    'python3',
    ['-c', `import zipfile; zipfile.ZipFile(${JSON.stringify(zipFile)}).extractall(${JSON.stringify(extractDir)})`],
    { stdio: 'inherit' },
  );

  const entries = fs.readdirSync(extractDir);
  const pkgRoot =
    entries.length === 1 && fs.statSync(path.join(extractDir, entries[0])).isDirectory()
      ? path.join(extractDir, entries[0])
      : extractDir;

  const portraitsDest = path.join(ROOT, 'public', 'console', 'portraits');
  const licensesDest = path.join(ROOT, 'public', 'console', 'licenses');
  const modelsDest = path.join(ROOT, 'local-assets', 'models');
  fs.mkdirSync(portraitsDest, { recursive: true });
  fs.mkdirSync(licensesDest, { recursive: true });
  fs.mkdirSync(modelsDest, { recursive: true });

  fs.copyFileSync(
    path.join(pkgRoot, 'roster', 'data', 'roster.json'),
    path.join(ROOT, 'src', 'data', 'consoleRoster.json'),
  );
  fs.copyFileSync(
    path.join(pkgRoot, 'roster', 'data', 'roster.json'),
    path.join(ROOT, 'public', 'console', 'roster.json'),
  );

  const copyDir = (src, dst, ext) => {
    let count = 0;
    for (const name of fs.readdirSync(src)) {
      if (ext && !name.endsWith(ext)) continue;
      fs.copyFileSync(path.join(src, name), path.join(dst, name));
      count++;
    }
    return count;
  };

  const pCount = copyDir(path.join(pkgRoot, 'roster', 'data', 'portraits'), portraitsDest, '.webp');
  const mCount = copyDir(path.join(pkgRoot, 'showoff', 'models'), modelsDest, '.glb');

  for (const [srcRel, dstName] of [
    ['ASSET-USAGE.md', 'ASSET-USAGE.md'],
    ['NOTICE', 'NOTICE.txt'],
    ['LICENSES/CC-BY-NC-4.0.txt', 'CC-BY-NC-4.0.txt'],
    ['LICENSE', 'CONSOLE-MIT.txt'],
  ]) {
    const srcPath = path.join(pkgRoot, srcRel);
    if (fs.existsSync(srcPath)) {
      fs.copyFileSync(srcPath, path.join(licensesDest, dstName));
    }
  }

  console.log(`[PRTS] Done! Extracted ${mCount} GLB models and ${pCount} WebP portraits.`);
  console.log('  - Local dev serves /models/*.glb automatically via Vite middleware.');
  console.log('  - Production R2 upload: npm run assets:upload-r2');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
