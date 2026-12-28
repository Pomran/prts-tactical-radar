/**
 * PRTS Tactical Poster Generator
 *
 * Composites the live Three.js 3D squad canvas + Doctor identity card +
 * Rhodes Island industrial graphics + Clue 1-7 status into a shareable 1200x675 PNG.
 */
import type { DoctorProfile } from '../types';

export interface TacticalPosterOptions {
  webglCanvas: HTMLCanvasElement | null;
  profile: DoctorProfile;
  locationName: string;
  collectedClues: number[];
  squadMode: boolean;
  nearbyCount: number;
}

export function generateTacticalPosterDataUrl(opts: TacticalPosterOptions): string {
  const W = 1200;
  const H = 675;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // 1. Deep Rhodes Island tactical background gradient
  const bg = ctx.createRadialGradient(W * 0.62, H * 0.45, 40, W * 0.5, H * 0.5, W * 0.8);
  bg.addColorStop(0, '#132238');
  bg.addColorStop(0.55, '#090f19');
  bg.addColorStop(1, '#04060a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle tactical grid
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Concentric radar rings behind the 3D squad
  const cx = W * 0.64;
  const cy = H * 0.52;
  for (const r of [110, 195, 280, 365]) {
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.14)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Diagonal caution accent bar top-left
  ctx.fillStyle = '#ffde00';
  ctx.fillRect(0, 0, 340, 6);
  ctx.fillStyle = '#00e5ff';
  ctx.fillRect(340, 0, W - 340, 2);

  // Giant background typography
  ctx.save();
  ctx.font = '900 130px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
  ctx.fillText('RHODES ISLAND', 42, H - 48);
  ctx.restore();

  // 2. Draw live WebGL 3D scene capture (centered right/full)
  if (opts.webglCanvas && opts.webglCanvas.width > 0 && opts.webglCanvas.height > 0) {
    try {
      const srcW = opts.webglCanvas.width;
      const srcH = opts.webglCanvas.height;
      const scale = Math.min((W * 0.92) / srcW, (H * 0.92) / srcH);
      const dw = srcW * scale;
      const dh = srcH * scale;
      ctx.drawImage(opts.webglCanvas, W * 0.58 - dw / 2, H * 0.52 - dh / 2, dw, dh);
    } catch {
      /* ignore cross-origin or blank canvas */
    }
  }

  // 3. Left Tactical Dossier Card (chamfered Arknights panel)
  const cardX = 44;
  const cardY = 56;
  const cardW = 430;
  const cardH = 562;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cardX, cardY);
  ctx.lineTo(cardX + cardW - 28, cardY);
  ctx.lineTo(cardX + cardW, cardY + 28);
  ctx.lineTo(cardX + cardW, cardY + cardH);
  ctx.lineTo(cardX + 24, cardY + cardH);
  ctx.lineTo(cardX, cardY + cardH - 24);
  ctx.closePath();
  ctx.fillStyle = 'rgba(8, 13, 22, 0.86)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Card header tag
  ctx.fillStyle = '#00e5ff';
  ctx.fillRect(cardX + 24, cardY + 26, 8, 22);
  ctx.font = 'bold 14px ui-monospace, monospace';
  ctx.fillStyle = '#00e5ff';
  ctx.fillText('PRTS // 3D 战术实景打卡战报', cardX + 42, cardY + 42);

  // Doctor Name & Level
  ctx.font = '900 38px system-ui, "Noto Sans SC", sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(opts.profile.name.slice(0, 14), cardX + 24, cardY + 102);

  // Level & Server pill
  ctx.fillStyle = 'rgba(255, 222, 0, 0.2)';
  ctx.fillRect(cardX + 24, cardY + 118, 96, 28);
  ctx.strokeStyle = '#ffde00';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(cardX + 24, cardY + 118, 96, 28);
  ctx.font = 'bold 15px ui-monospace, monospace';
  ctx.fillStyle = '#ffde00';
  ctx.fillText(`Lv.${opts.profile.level}`, cardX + 38, cardY + 137);

  ctx.fillStyle = 'rgba(0, 229, 255, 0.16)';
  ctx.fillRect(cardX + 130, cardY + 118, 136, 28);
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.6)';
  ctx.strokeRect(cardX + 130, cardY + 118, 136, 28);
  ctx.fillStyle = '#00e5ff';
  ctx.fillText(opts.profile.server, cardX + 142, cardY + 137);

  // UID
  ctx.font = 'bold 16px ui-monospace, monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(`GAME UID // `, cardX + 24, cardY + 178);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(opts.profile.uid, cardX + 144, cardY + 178);

  // Deployed Squad section
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.beginPath();
  ctx.moveTo(cardX + 24, cardY + 198);
  ctx.lineTo(cardX + cardW - 24, cardY + 198);
  ctx.stroke();

  ctx.font = 'bold 13px ui-monospace, monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(opts.squadMode ? 'DEPLOYED 3D SQUAD // 罗德岛出击编队' : 'ASSISTANT // 助理干员', cardX + 24, cardY + 224);

  const squadNames = [
    `★ ${opts.profile.assistant.cnName} (${opts.profile.assistant.name})`,
    ...(opts.squadMode
      ? opts.profile.supportOperators.slice(0, 2).map((s) => `· ${s.operator.cnName} (${s.operator.name})`)
      : []),
  ];
  squadNames.forEach((line, idx) => {
    ctx.font = idx === 0 ? 'bold 20px system-ui, "Noto Sans SC", sans-serif' : '600 16px system-ui, "Noto Sans SC", sans-serif';
    ctx.fillStyle = idx === 0 ? '#ffde00' : '#e2e8f0';
    ctx.fillText(line.slice(0, 28), cardX + 24, cardY + 258 + idx * 30);
  });

  // Motto
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.fillRect(cardX + 24, cardY + 345, cardW - 48, 54);
  ctx.fillStyle = '#ffde00';
  ctx.fillRect(cardX + 24, cardY + 345, 4, 54);
  ctx.font = 'italic 14px system-ui, "Noto Sans SC", sans-serif';
  ctx.fillStyle = '#cbd5e1';
  const motto = (opts.profile.motto || '罗德岛战术信标已部署，欢迎同城博士联机！').slice(0, 32);
  ctx.fillText(motto, cardX + 38, cardY + 377);

  // Clue 1-7 Reception Progress
  ctx.font = 'bold 13px ui-monospace, monospace';
  ctx.fillStyle = '#00e5ff';
  ctx.fillText(`RECEPTION CLUES // 街区线索收集 (${opts.collectedClues.length}/7)`, cardX + 24, cardY + 432);

  for (let i = 1; i <= 7; i++) {
    const bx = cardX + 24 + (i - 1) * 55;
    const by = cardY + 446;
    const owned = opts.collectedClues.includes(i);
    ctx.fillStyle = owned ? 'rgba(255, 222, 0, 0.25)' : 'rgba(15, 23, 42, 0.8)';
    ctx.fillRect(bx, by, 46, 36);
    ctx.strokeStyle = owned ? '#ffde00' : 'rgba(100, 116, 139, 0.45)';
    ctx.lineWidth = owned ? 2 : 1;
    ctx.strokeRect(bx, by, 46, 36);
    ctx.font = 'bold 16px ui-monospace, monospace';
    ctx.fillStyle = owned ? '#ffde00' : '#475569';
    ctx.fillText(String(i), bx + 18, by + 24);
  }

  // Location & Telemetry Footer inside card
  ctx.font = '12px ui-monospace, monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(`SECTOR: ${opts.locationName.slice(0, 30)}`, cardX + 24, cardY + 514);
  ctx.fillText(
    `RADAR CONTACTS: ${opts.nearbyCount} DOCTORS · ${new Date().toLocaleDateString('zh-CN')}`,
    cardX + 24,
    cardY + 536,
  );

  // Top-right PRTS Stamp
  ctx.font = 'bold 14px ui-monospace, monospace';
  ctx.fillStyle = 'rgba(0, 229, 255, 0.85)';
  ctx.fillText('PRTS TACTICAL RADAR × 3D HOLOGRAPH v4.0', W - 385, 36);
  ctx.font = '11px ui-monospace, monospace';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
  ctx.fillText('3D Models: Douglath / arknights-character-console (CC BY-NC 4.0)', W - 460, H - 18);

  return canvas.toDataURL('image/png');
}
