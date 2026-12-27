/**
 * Single-operator export utilities:
 *  - downloadRawGlb(): downloads the original .glb model
 *  - exportStandaloneHtml(): packs the GLB (base64) + interactive Three.js viewer + CC BY-NC 4.0 notices
 */
import type { ConsoleModelRecord } from '../types';
import { getModelUrl, PROF_META } from '../data/consoleCatalog';

const TRANS: Record<string, string> = {
  ł: 'l',
  Ł: 'L',
  æ: 'ae',
  Æ: 'AE',
  ø: 'o',
  Ø: 'O',
  ß: 'ss',
  đ: 'd',
  œ: 'oe',
};

function ascii(s?: string | null): string {
  return String(s || '')
    .replace(/[łŁæÆøØßđœ]/g, (c) => TRANS[c] || c)
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function escHtml(s?: string | null): string {
  return String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c),
  );
}

export function getExportStem(r: ConsoleModelRecord): string {
  return [r.code || 'NOCODE', ascii(r.appellation || r.nameEn) || 'operator', r.asset.slice(0, 8)].join(
    '_',
  );
}

function bytesToBase64(bytes: ArrayBuffer): string {
  const u = new Uint8Array(bytes);
  let out = '';
  for (let i = 0; i < u.length; i += 0x8000) {
    out += String.fromCharCode(...u.subarray(i, i + 0x8000));
  }
  return btoa(out);
}

function triggerDownload(filename: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 2000);
}

export async function downloadRawGlb(r: ConsoleModelRecord): Promise<number> {
  const res = await fetch(getModelUrl(r.glb));
  if (!res.ok) throw new Error(`模型下载失败 (HTTP ${res.status})`);
  const buf = await res.arrayBuffer();
  triggerDownload(`${getExportStem(r)}.glb`, new Blob([buf], { type: 'model/gltf-binary' }));
  return buf.byteLength;
}

async function fetchLicenseText(path: string, fallback: string): Promise<string> {
  try {
    const res = await fetch(path);
    if (!res.ok) return fallback;
    return await res.text();
  } catch {
    return fallback;
  }
}

export async function exportStandaloneHtml(r: ConsoleModelRecord, accent: string): Promise<number> {
  const res = await fetch(getModelUrl(r.glb));
  if (!res.ok) throw new Error(`模型加载失败 (HTTP ${res.status})`);
  const glbBase64 = bytesToBase64(await res.arrayBuffer());

  const [usageText, noticeText] = await Promise.all([
    fetchLicenseText('/console/licenses/ASSET-USAGE.md', 'CC BY-NC 4.0 · Douglath / arknights-character-console'),
    fetchLicenseText('/console/licenses/NOTICE.txt', '非官方同人项目 · 明日方舟角色版权归鹰角网络及相关权利人。'),
  ]);

  const prof = PROF_META[r.prof];
  const profLabel = prof ? `${prof.zh} ${prof.en}` : r.profZh;

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escHtml(r.name)} · PRTS 全息单体档案</title>
<style>
  html,body{margin:0;height:100%;background:#080b10;color:#e2e8f0;font:14px/1.5 ui-monospace,"Noto Sans SC","PingFang SC",sans-serif;overflow:hidden}
  canvas{position:fixed;inset:0;width:100%;height:100%;cursor:grab}
  canvas:active{cursor:grabbing}
  .top-bar{position:fixed;left:0;top:0;width:240px;height:3px;background:${escHtml(accent)}}
  .info{position:fixed;left:28px;bottom:28px;max-width:460px;pointer-events:none}
  .code{font-size:12px;letter-spacing:.2em;color:#94a3b8}
  .stars{color:#ffd23f;margin-left:10px}
  h1{margin:4px 0;font-size:44px;font-weight:900;letter-spacing:.04em;color:#fff}
  h1 small{display:block;font-size:13px;letter-spacing:.28em;color:#94a3b8;font-weight:500}
  .prof{display:inline-block;background:${escHtml(accent)};color:#090d14;font-weight:900;padding:3px 12px;margin:8px 0;border-radius:3px}
  .chips span{display:inline-block;border:1px solid rgba(255,255,255,.22);padding:2px 8px;margin:0 4px 4px 0;font-size:11px;border-radius:3px}
  .meta{font-size:11px;color:#64748b;margin-top:8px}
  .controls{position:fixed;right:24px;top:24px;display:flex;gap:6px;flex-wrap:wrap}
  .controls button{background:rgba(13,20,32,.8);color:#e2e8f0;border:1px solid rgba(0,229,255,.35);height:32px;padding:0 12px;cursor:pointer;font:inherit;font-size:12px;border-radius:4px}
  .controls button.on{background:${escHtml(accent)};color:#090d14;border-color:${escHtml(accent)};font-weight:700}
  .licenses{position:fixed;right:20px;bottom:20px;max-width:540px;background:#0d1420;border:1px solid #334155;padding:8px 12px;max-height:55vh;overflow:auto;font-size:11px;border-radius:6px}
  .licenses pre{white-space:pre-wrap;overflow-wrap:anywhere;color:#94a3b8}
</style>
<script type="importmap">
{
  "imports": {
    "three": "https://cdn.jsdelivr.net/npm/three@0.175.0/build/three.module.js",
    "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.175.0/examples/jsm/"
  }
}
</script>
</head>
<body>
<canvas id="c"></canvas>
<div class="top-bar"></div>
<div class="controls">
  <button id="btnIdle" class="on">待机 IDLE</button>
  <button id="btnRun">跑动 RUN</button>
  <button id="btnRig">测试动作 RIG</button>
  <button id="btnBones">骨骼 BONES</button>
</div>
<div class="info">
  <div class="code">${escHtml(r.code || 'PRTS')}<span class="stars">${'★'.repeat(r.rarity)}</span></div>
  <h1>${escHtml(r.name)}<small>${escHtml((r.appellation || r.nameEn || '').toUpperCase())}</small></h1>
  <div class="prof">${escHtml(profLabel)}</div>
  <div class="chips">${r.factions.map((f) => `<span>${escHtml(f)}</span>`).join('')}${r.ip ? `<span>${escHtml(r.ip)}</span>` : ''}</div>
  <div style="margin-top:6px;color:#cbd5e1;font-size:13px">${escHtml(r.usage || r.desc || '')}</div>
  <div class="meta">MODEL ${escHtml(r.model)} · FORM ${escHtml(r.form)} · ASSET ${escHtml(r.key)}<br/>导出自 PRTS 方舟雷达 × 干员全息控制台 · 模型资源归属 Douglath / CC BY-NC 4.0</div>
</div>
<details class="licenses">
  <summary style="cursor:pointer;color:#00e5ff;font-weight:700">使用条款与版权声明 (CC BY-NC 4.0)</summary>
  <pre>${escHtml(usageText)}\n\n---\n\n${escHtml(noticeText)}</pre>
</details>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(26, innerWidth / innerHeight, 0.1, 500);
scene.add(new THREE.HemisphereLight(0xfff8f0, 0x243044, 1.9));
const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(-6, 10, 9); scene.add(key);
const rim = new THREE.DirectionalLight(${JSON.stringify(accent)}, 2.4); rim.position.set(8, 5, -9); scene.add(rim);

const bin = Uint8Array.from(atob('${glbBase64}'), c => c.charCodeAt(0)).buffer;
const gltf = await new GLTFLoader().parseAsync(bin, '');
const root = gltf.scene;
const box = new THREE.Box3().setFromObject(root);
const size = box.getSize(new THREE.Vector3());
const center = box.getCenter(new THREE.Vector3());
const scale = 5 / Math.max(size.y, 0.01);
root.scale.setScalar(scale);
root.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
scene.add(root);

const mixer = new THREE.AnimationMixer(root);
let activeClip = gltf.animations.find(c => c.name === 'Idle') || gltf.animations[0] || null;
if (activeClip) mixer.clipAction(activeClip).play();

const playClip = (names) => {
  mixer.stopAllAction();
  const c = names.map(n => gltf.animations.find(a => a.name === n)).find(Boolean) || gltf.animations[0];
  activeClip = c || null;
  if (activeClip) mixer.clipAction(activeClip).play();
};
document.getElementById('btnIdle').onclick = (e) => { playClip(['Idle']); setOn(e.target); };
document.getElementById('btnRun').onclick = (e) => { playClip(['Run_InPlace','Run_In_Place','Run','Walk_InPlace','Walk']); setOn(e.target); };
document.getElementById('btnRig').onclick = (e) => { playClip(['Rig_Test']); setOn(e.target); };
let skel = null;
document.getElementById('btnBones').onclick = (e) => {
  if (skel) { scene.remove(skel); skel = null; e.target.classList.remove('on'); }
  else { skel = new THREE.SkeletonHelper(root); scene.add(skel); e.target.classList.add('on'); }
};
function setOn(el) { ['btnIdle','btnRun','btnRig'].forEach(id => document.getElementById(id).classList.remove('on')); el.classList.add('on'); }

const orbit = { yaw: -0.35, pitch: 0.08, zoom: 1 };
let drag = null, lastInput = 0;
canvas.onpointerdown = e => { drag = { x: e.clientX, y: e.clientY, yaw: orbit.yaw, pitch: orbit.pitch }; canvas.setPointerCapture(e.pointerId); };
canvas.onpointermove = e => { if (!drag) return; orbit.yaw = drag.yaw - (e.clientX - drag.x) * 0.008; orbit.pitch = Math.max(-0.2, Math.min(0.8, drag.pitch + (e.clientY - drag.y) * 0.005)); lastInput = performance.now(); };
canvas.onpointerup = () => drag = null;
canvas.onwheel = e => { e.preventDefault(); orbit.zoom = Math.max(0.55, Math.min(1.7, orbit.zoom * (1 + e.deltaY * 0.001))); };

const fit = () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', fit); fit();
const t0 = performance.now();
(function loop() {
  const t = (performance.now() - t0) / 1000;
  if (performance.now() - lastInput > 3000) orbit.yaw += 0.003;
  if (activeClip) mixer.setTime(t % (activeClip.duration || 1));
  const d = 17.5 * orbit.zoom;
  camera.position.set(Math.sin(orbit.yaw) * Math.cos(orbit.pitch) * d, 2.5 + Math.sin(orbit.pitch) * d, Math.cos(orbit.yaw) * Math.cos(orbit.pitch) * d);
  camera.lookAt(0, 2.5, 0);
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
})();
</script>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  triggerDownload(`${getExportStem(r)}.html`, blob);
  return blob.size;
}
