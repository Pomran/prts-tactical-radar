#!/usr/bin/env node
/**
 * Batch uploads local 3D GLB models (and optionally WebP portraits) to Cloudflare R2
 * with immutable cache headers (`public, max-age=31536000, immutable`).
 *
 * Usage:
 *   R2_BUCKET=prts-models npm run assets:upload-r2
 *   R2_BUCKET=prts-models INCLUDE_PORTRAITS=1 CONCURRENCY=6 node scripts/upload-r2.mjs
 */
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BUCKET = process.env.R2_BUCKET || 'prts-models';
const CONCURRENCY = Math.max(1, Math.min(12, Number(process.env.CONCURRENCY || 6)));
const INCLUDE_PORTRAITS = process.env.INCLUDE_PORTRAITS === '1';

const jobs = [];

const modelsDir = path.join(ROOT, 'local-assets', 'models');
if (!fs.existsSync(modelsDir)) {
  console.error('[PRTS R2] Missing ./local-assets/models. Run `npm run assets:setup` first.');
  process.exit(1);
}

for (const name of fs.readdirSync(modelsDir)) {
  if (!name.endsWith('.glb')) continue;
  jobs.push({
    key: `models/${name}`,
    file: path.join(modelsDir, name),
    contentType: 'model/gltf-binary',
  });
}

if (INCLUDE_PORTRAITS) {
  const portraitsDir = path.join(ROOT, 'public', 'console', 'portraits');
  if (fs.existsSync(portraitsDir)) {
    for (const name of fs.readdirSync(portraitsDir)) {
      if (!name.endsWith('.webp')) continue;
      jobs.push({
        key: `console/portraits/${name}`,
        file: path.join(portraitsDir, name),
        contentType: 'image/webp',
      });
    }
  }
}

console.log(`[PRTS R2] Uploading ${jobs.length} objects to R2 bucket "${BUCKET}" (concurrency=${CONCURRENCY})...`);

let index = 0;
let completed = 0;
let failed = 0;

function uploadOne(job) {
  return new Promise((resolve) => {
    const child = spawn(
      'npx',
      [
        'wrangler',
        'r2',
        'object',
        'put',
        `${BUCKET}/${job.key}`,
        '--file',
        job.file,
        '--content-type',
        job.contentType,
        '--cache-control',
        'public, max-age=31536000, immutable',
        '--remote',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );

    let errText = '';
    child.stderr.on('data', (d) => {
      errText += d.toString();
    });
    child.on('close', (code) => {
      if (code === 0) {
        completed++;
        if (completed % 20 === 0 || completed === jobs.length) {
          console.log(`[PRTS R2] Progress: ${completed}/${jobs.length} uploaded (${failed} failed)`);
        }
      } else {
        failed++;
        console.error(`[PRTS R2] Failed ${job.key}: ${errText.trim().slice(0, 200)}`);
      }
      resolve();
    });
  });
}

async function worker() {
  while (index < jobs.length) {
    const job = jobs[index++];
    await uploadOne(job);
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
console.log(`[PRTS R2] Finished! ${completed} uploaded, ${failed} failed.`);
if (failed > 0) process.exit(1);
