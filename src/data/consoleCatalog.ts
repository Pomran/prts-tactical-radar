import consoleRosterRaw from './consoleRoster.json';
import { OPERATOR_DATABASE, createOperatorAvatarSVG } from './operators';
import type {
  ConsoleModelRecord,
  ConsoleProfCode,
  ConsoleRosterData,
  DoctorProfile,
  Operator,
  OperatorClass,
} from '../types';

// ---------------------------------------------------------------------------
// Asset URL configuration (local dev / Worker R2 / Custom CDN)
// ---------------------------------------------------------------------------
const MODEL_BASE = ((import.meta as any).env?.VITE_MODEL_BASE_URL || '').replace(/\/+$/, '');
const PORTRAIT_BASE = ((import.meta as any).env?.VITE_PORTRAIT_BASE_URL || '').replace(/\/+$/, '');

export function getPortraitUrl(asset: string): string {
  if (PORTRAIT_BASE) return `${PORTRAIT_BASE}/${asset}.webp`;
  return `/console/portraits/${asset}.webp`;
}

export function getModelUrl(glb: string): string {
  const normalized = glb.replace(/^\/+/, '');
  if (MODEL_BASE) return `${MODEL_BASE}/${normalized}`;
  return `/${normalized}`;
}

// ---------------------------------------------------------------------------
// Visual tokens ported from arknights-character-console/roster/shared/glyphs.mjs
// ---------------------------------------------------------------------------
export const PROF_ORDER: ConsoleProfCode[] = [
  'PIONEER',
  'WARRIOR',
  'TANK',
  'SNIPER',
  'CASTER',
  'MEDIC',
  'SUPPORT',
  'SPECIAL',
];

export const PROF_META: Record<
  ConsoleProfCode,
  { zh: string; en: string; classType: OperatorClass; pathD: string }
> = {
  PIONEER: {
    zh: '先锋',
    en: 'VANGUARD',
    classType: 'Vanguard',
    pathD: 'M4 3h3v18H4zM8 4l12 4-12 4zM8 14h6l-2 3 2 3H8z',
  },
  WARRIOR: {
    zh: '近卫',
    en: 'GUARD',
    classType: 'Guard',
    pathD: 'M17.5 2.5 21.5 2.5 21.5 6.5 10 18 6 14zM4.5 13.5 10.5 19.5 9 21 7 19 4 22 2 20 5 17 3 15z',
  },
  TANK: {
    zh: '重装',
    en: 'DEFENDER',
    classType: 'Defender',
    pathD: 'M12 2 21 5v6c0 6-4 9.5-9 11-5-1.5-9-5-9-11V5zm0 4-5 1.8V11c0 3.8 2.2 6 5 7.2z',
  },
  SNIPER: {
    zh: '狙击',
    en: 'SNIPER',
    classType: 'Sniper',
    pathD:
      'M11 1h2v5.1a6 6 0 0 1 4.9 4.9H23v2h-5.1a6 6 0 0 1-4.9 4.9V23h-2v-5.1A6 6 0 0 1 6.1 13H1v-2h5.1A6 6 0 0 1 11 6.1zm1 7a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0 3a1 1 0 1 1 0 2 1 1 0 0 1 0-2z',
  },
  CASTER: {
    zh: '术师',
    en: 'CASTER',
    classType: 'Caster',
    pathD: 'M12 1 15 9 23 12 15 15 12 23 9 15 1 12 9 9zm0 7.5L10.6 12 12 15.5 13.4 12z',
  },
  MEDIC: {
    zh: '医疗',
    en: 'MEDIC',
    classType: 'Medic',
    pathD: 'M9 2h6v7h7v6h-7v7H9v-7H2V9h7z',
  },
  SUPPORT: {
    zh: '辅助',
    en: 'SUPPORTER',
    classType: 'Supporter',
    pathD:
      'M12 1.5 21 6.75v10.5L12 22.5 3 17.25V6.75zm0 3.5L6 8.5v7l6 3.5 6-3.5v-7zm0 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
  },
  SPECIAL: {
    zh: '特种',
    en: 'SPECIALIST',
    classType: 'Specialist',
    pathD:
      'M12 1 14.5 9.5 23 12 14.5 14.5 12 23 9.5 14.5 1 12 9.5 9.5zM4 4l5 3.5L7.5 9zM20 20l-5-3.5 1.5-1.5z',
  },
};

export const CLASS_TO_PROF: Record<OperatorClass, ConsoleProfCode> = {
  Vanguard: 'PIONEER',
  Guard: 'WARRIOR',
  Defender: 'TANK',
  Sniper: 'SNIPER',
  Caster: 'CASTER',
  Medic: 'MEDIC',
  Supporter: 'SUPPORT',
  Specialist: 'SPECIAL',
};

export const RARITY_COLOR: Record<number, string> = {
  6: '#ff9b21',
  5: '#ffd23f',
  4: '#c9a7ff',
  3: '#4fc8ff',
  2: '#c6e27a',
  1: '#d0d0d0',
};

export const CHAPTER_STYLE: Record<
  string,
  { accent: string; ink: string; paper: string; ref: string }
> = {
  rhodes: { accent: '#00e5ff', ink: '#0c0d10', paper: '#e9e8e3', ref: '主线 · 罗德岛 / 巴别塔' },
  yan: { accent: '#ef4444', ink: '#1a1412', paper: '#efe6d6', ref: '怀黍离 / 登临意 · 水墨与朱印' },
  columbia: { accent: '#3b82f6', ink: '#0d1730', paper: '#f2efe6', ref: '孤星 · 复古航天与科研图纸' },
  victoria: { accent: '#d4af37', ink: '#121418', paper: '#e8e4da', ref: '维多利亚 / 长夜临光 · 纹章与骑士竞技' },
  north: { accent: '#7dd3fc', ink: '#0f1114', paper: '#e6e2da', ref: '叙拉古人 · 黑色电影 / 谢拉格雪境' },
  sea: { accent: '#2dd4bf', ink: '#04131a', paper: '#e5f1ef', ref: '愚人号 / 空想花庭 · 深海与圣光' },
  frontier: { accent: '#fb923c', ink: '#17110c', paper: '#efe4d2', ref: '沙洲遗闻 / 崔林特尔梅之金 · 沙海与金' },
  crossover: { accent: '#f43f5e', ink: '#111', paper: '#f4f1ea', ref: '各联动活动 · 跨界特派' },
  mujica: { accent: '#e11d48', ink: '#07050a', paper: '#efe7da', ref: '无忧梦呓 · 哥特剧场 / 面具与玫瑰' },
};

// ---------------------------------------------------------------------------
// Roster Index (426 models / 423 forms / 385 persons)
// ---------------------------------------------------------------------------
export const CONSOLE_ROSTER = consoleRosterRaw as unknown as ConsoleRosterData;
export const CONSOLE_RECORDS: ConsoleModelRecord[] = CONSOLE_ROSTER.records;
export const CONSOLE_SUMMARY = CONSOLE_ROSTER.summary;

export const CONSOLE_BY_ASSET = new Map<string, ConsoleModelRecord>(
  CONSOLE_RECORDS.map((r) => [r.asset, r]),
);
export const CONSOLE_BY_KEY = new Map<string, ConsoleModelRecord>(
  CONSOLE_RECORDS.map((r) => [r.key, r]),
);
export const CONSOLE_BY_FORM = new Map<string, ConsoleModelRecord[]>();
export const CONSOLE_BY_PERSON = new Map<string, ConsoleModelRecord[]>();
export const CONSOLE_BY_NAME = new Map<string, ConsoleModelRecord[]>();

for (const rec of CONSOLE_RECORDS) {
  const byForm = CONSOLE_BY_FORM.get(rec.form) || [];
  byForm.push(rec);
  CONSOLE_BY_FORM.set(rec.form, byForm);

  const byPerson = CONSOLE_BY_PERSON.get(rec.person) || [];
  byPerson.push(rec);
  CONSOLE_BY_PERSON.set(rec.person, byPerson);

  const byName = CONSOLE_BY_NAME.get(rec.name) || [];
  byName.push(rec);
  CONSOLE_BY_NAME.set(rec.name, byName);
}

// ---------------------------------------------------------------------------
// Color extraction helper (picks vibrant highlight color from model palette)
// ---------------------------------------------------------------------------
function pickAccentColor(rec: ConsoleModelRecord): string {
  const chapterAccent = CHAPTER_STYLE[rec.chapter]?.accent || RARITY_COLOR[rec.rarity] || '#00e5ff';
  let best = '';
  let bestScore = -1;

  for (const hex of rec.colors || []) {
    if (!/^#[0-9a-fA-F]{6}$/.test(hex)) continue;
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const lum = (max + min) / 2;
    const sat = max === min ? 0 : (max - min) / (1 - Math.abs(2 * lum - 1));
    // Prefer bright-enough, saturated colors that stand out on PRTS dark UI
    if (lum < 0.25 || lum > 0.88) continue;
    const score = sat * 2 + (1 - Math.abs(lum - 0.56));
    if (score > bestScore) {
      bestScore = score;
      best = hex;
    }
  }
  return bestScore > 0.55 && best ? best : chapterAccent;
}

const REGION_OR_FACTION_MAP: Record<string, string> = {
  罗德岛: 'Rhodes Island',
  龙门: 'Lungmen',
  谢拉格: 'Kjerag',
  喀兰贸易: 'Kjerag',
  企鹅物流: 'Penguin Logistics',
  深海猎人: 'Abyssal Hunters',
  卡西米尔: 'Kazimierz',
  维多利亚: 'Victoria',
  乌萨斯: 'Ursus',
  卡兹戴尔: 'Sarkaz',
  莱茵生命: 'Rhine Lab',
  岁: 'Sui',
  伊比利亚: 'Iberia',
  叙拉古: 'Siracusa',
  拉特兰: 'Laterano',
  萨米: 'Sami',
  东国: 'Higashi',
  米诺斯: 'Minos',
  炎: 'Yan',
  莱塔尼亚: 'Leithanien',
  雷姆必拓: 'Rim Billiton',
  玻利瓦尔: 'Bolivar',
  巴别塔: 'Babel',
  哥伦比亚: 'Columbia',
  阿戈尔: 'Aegir',
  汐斯塔: 'Siesta',
  萨尔贡: 'Sargon',
  彩虹小队: 'Team Rainbow',
  怪物猎人: 'Monster Hunter',
  迷宫饭: 'Dungeon Meshi',
};

function mapConsoleFaction(rec: ConsoleModelRecord): string {
  if (rec.ip) return rec.ip;
  for (const f of rec.factions || []) {
    if (REGION_OR_FACTION_MAP[f]) return REGION_OR_FACTION_MAP[f];
  }
  if (rec.region && REGION_OR_FACTION_MAP[rec.region]) {
    return REGION_OR_FACTION_MAP[rec.region];
  }
  return rec.factions?.[0] || rec.region || 'Rhodes Island';
}

// ---------------------------------------------------------------------------
// Fused Operator Database:
//   - Keeps all 172 curated radar operators (preserving IDs, quotes, skills, SVG fallbacks)
//   - Attaches exact 3D console models + WebP portraits to the 165 matching curated operators
//   - Appends the remaining ~261 3D console operators/alters/variants (total 430+ operators!)
// ---------------------------------------------------------------------------
function buildFusedOperators(): Operator[] {
  const usedAssets = new Set<string>();
  const fused: Operator[] = [];

  // Pass 1: Enrich curated operators from OPERATOR_DATABASE
  for (const op of OPERATOR_DATABASE) {
    const candidates = CONSOLE_BY_NAME.get(op.cnName) || [];
    const targetProf = CLASS_TO_PROF[op.classType];
    const matched =
      candidates.find((c) => !usedAssets.has(c.asset) && c.prof === targetProf) ||
      candidates.find((c) => !usedAssets.has(c.asset)) ||
      CONSOLE_RECORDS.find(
        (c) =>
          !usedAssets.has(c.asset) &&
          ((c.nameEn && c.nameEn.toLowerCase() === op.name.toLowerCase()) ||
            (c.appellation && c.appellation.toLowerCase() === op.name.toLowerCase())),
      );

    if (matched) {
      usedAssets.add(matched.asset);
      fused.push({
        ...op,
        avatar: getPortraitUrl(matched.asset),
        fallbackAvatar: op.avatar,
        modelAsset: matched.asset,
        modelKey: matched.key,
        modelGlb: matched.glb,
        characterFormId: matched.form,
        personId: matched.person,
        operatorCode: matched.code,
        chapter: matched.chapter,
        isAlter: matched.alt,
        collabIp: matched.ip,
        has3DModel: true,
      });
    } else {
      fused.push({
        ...op,
        fallbackAvatar: op.avatar,
        has3DModel: false,
      });
    }
  }

  // Pass 2: Append all remaining 3D console models/alters/variants
  const usedIds = new Set(fused.map((o) => o.id));
  for (const rec of CONSOLE_RECORDS) {
    if (usedAssets.has(rec.asset)) continue;
    usedAssets.add(rec.asset);

    let id = `op_${rec.form}`;
    if (usedIds.has(id) || rec.variants > 1) {
      id = `op_${rec.form}_${rec.asset.slice(0, 6)}`;
    }
    id = id.slice(0, 40);
    usedIds.add(id);

    const profMeta = PROF_META[rec.prof] || PROF_META.WARRIOR;
    const accent = pickAccentColor(rec);
    const svgFallback = createOperatorAvatarSVG(
      accent,
      rec.colors?.[0] || '#1e293b',
      accent,
      'HUMAN',
      '',
      `${rec.rarity}★`,
    );

    fused.push({
      id,
      name: rec.appellation || rec.nameEn || rec.name,
      cnName: rec.name,
      rarity: rec.rarity,
      classType: profMeta.classType,
      faction: mapConsoleFaction(rec),
      avatar: getPortraitUrl(rec.asset),
      fallbackAvatar: svgFallback,
      color: accent,
      quote: rec.usage || rec.desc || '罗德岛战术干员已连接 PRTS 全息神经终端。',
      masterySkill: `${profMeta.zh} · ${rec.pos === 'RANGED' ? '远程位' : '近战位'}`,
      moduleLevel: rec.rarity >= 5 ? 3 : 1,
      modelAsset: rec.asset,
      modelKey: rec.key,
      modelGlb: rec.glb,
      characterFormId: rec.form,
      personId: rec.person,
      operatorCode: rec.code,
      chapter: rec.chapter,
      isAlter: rec.alt,
      collabIp: rec.ip,
      has3DModel: true,
    });
  }

  return fused;
}

export const FUSED_OPERATORS: Operator[] = buildFusedOperators();

const OPERATOR_BY_ID = new Map<string, Operator>(FUSED_OPERATORS.map((o) => [o.id, o]));
const OPERATOR_BY_ASSET = new Map<string, Operator>(
  FUSED_OPERATORS.filter((o) => o.modelAsset).map((o) => [o.modelAsset!, o]),
);
const OPERATOR_BY_KEY = new Map<string, Operator>(
  FUSED_OPERATORS.filter((o) => o.modelKey).map((o) => [o.modelKey!, o]),
);
const OPERATOR_BY_CN = new Map<string, Operator>();
for (const o of FUSED_OPERATORS) {
  if (!OPERATOR_BY_CN.has(o.cnName)) OPERATOR_BY_CN.set(o.cnName, o);
}

/**
 * Resolves an operator from id, console asset hash, console key, or Chinese name.
 * Also upgrades stale localStorage operator objects (from before the 3D fusion)
 * with live 3D model metadata & WebP portraits automatically.
 */
export function resolveOperator(input?: {
  id?: string;
  opId?: string;
  modelAsset?: string;
  modelKey?: string;
  cnName?: string;
}): Operator | undefined {
  if (!input) return undefined;
  if (input.modelKey && OPERATOR_BY_KEY.has(input.modelKey)) {
    return OPERATOR_BY_KEY.get(input.modelKey);
  }
  if (input.modelAsset && OPERATOR_BY_ASSET.has(input.modelAsset)) {
    return OPERATOR_BY_ASSET.get(input.modelAsset);
  }
  const id = input.id || input.opId;
  if (id && OPERATOR_BY_ID.has(id)) {
    return OPERATOR_BY_ID.get(id);
  }
  if (input.cnName && OPERATOR_BY_CN.has(input.cnName)) {
    return OPERATOR_BY_CN.get(input.cnName);
  }
  return undefined;
}

/** Ensures a persisted Operator object has up-to-date 3D model fields & portrait URL. */
export function hydrateOperator(op: Operator): Operator {
  const matched = resolveOperator({
    id: op.id,
    modelAsset: op.modelAsset,
    modelKey: op.modelKey,
    cnName: op.cnName,
  });
  if (!matched) return op;
  // Preserve user-uploaded custom data URL if it wasn't an old built-in SVG
  const isCustomUpload =
    op.avatar &&
    op.avatar.startsWith('data:image/') &&
    !op.avatar.startsWith('data:image/svg+xml');
  return {
    ...matched,
    avatar: isCustomUpload ? op.avatar : matched.avatar,
  };
}

export function getConsoleRecordForOperator(op?: Operator | null): ConsoleModelRecord | undefined {
  if (!op) return undefined;
  if (op.modelAsset) return CONSOLE_BY_ASSET.get(op.modelAsset);
  if (op.modelKey) return CONSOLE_BY_KEY.get(op.modelKey);
  const candidates = CONSOLE_BY_NAME.get(op.cnName);
  return candidates?.[0];
}

export function getOperatorForConsoleRecord(rec: ConsoleModelRecord): Operator {
  return OPERATOR_BY_ASSET.get(rec.asset) || OPERATOR_BY_KEY.get(rec.key) || FUSED_OPERATORS[0];
}

export function getRelatedConsoleRecords(personId?: string, excludeAsset?: string): ConsoleModelRecord[] {
  if (!personId) return [];
  return (CONSOLE_BY_PERSON.get(personId) || []).filter((r) => r.asset !== excludeAsset);
}

// ---------------------------------------------------------------------------
// Optional Tactical Drill Doctors (演习模拟信号) — lets users test radar +
// 3D holographic dossiers & interactions locally even when offline/alone.
// ---------------------------------------------------------------------------
export function createTacticalDrillDoctors(centerLat: number, centerLng: number): DoctorProfile[] {
  const pickOp = (cnName: string, fallbackIdx: number) =>
    resolveOperator({ cnName }) || FUSED_OPERATORS[fallbackIdx] || FUSED_OPERATORS[0];

  const drills: Array<{
    id: string;
    name: string;
    title: string;
    level: number;
    uid: string;
    server: DoctorProfile['server'];
    assistant: string;
    supports: [string, string];
    motto: string;
    dLat: number;
    dLng: number;
    sanity: number;
    wanted: number[];
    extra: number[];
    isBeacon?: boolean;
    beaconMsg?: string;
  }> = [
    {
      id: 'drill_wisadel',
      name: 'Dr.Babel_Zero',
      title: '巴别塔战术演习指挥官',
      level: 120,
      uid: '90124851',
      server: 'CN_OFFICIAL',
      assistant: '维什戴尔',
      supports: ['伊内丝', '逻各斯'],
      motto: '“爆破坐标已标定！需要专三祖宗助战的博士请直接发送演习信号。”',
      dLat: 0.0038,
      dLng: 0.0046,
      sanity: 132,
      wanted: [4, 6],
      extra: [1, 7],
    },
    {
      id: 'drill_shu',
      name: 'Dr.Yan_Shu',
      title: '大荒城农学顾问',
      level: 120,
      uid: '77410293',
      server: 'CN_OFFICIAL',
      assistant: '黍',
      supports: ['令', '重岳'],
      motto: '“春耕秋收，岁家全员精二专三常驻，缺线索 7 的尽管拿去。”',
      dLat: -0.0042,
      dLng: 0.0034,
      sanity: 96,
      wanted: [3, 5],
      extra: [7, 2],
    },
    {
      id: 'drill_texas_alt',
      name: 'Dr.Siracusa_7',
      title: '企鹅物流夜班调度',
      level: 118,
      uid: '51908421',
      server: 'CN_BILIBILI',
      assistant: '缄默德克萨斯',
      supports: ['能天使', '麒麟R夜刀'],
      motto: '“肉鸽 N15 速通小队招募中，点击查看我的 3D 缄默德克萨斯全息投影！”',
      dLat: 0.0021,
      dLng: -0.0052,
      sanity: 64,
      wanted: [2, 4],
      extra: [5, 6],
    },
    {
      id: 'drill_kaltsit',
      name: 'Dr.Mon3tr_Lab',
      title: '罗德岛医疗部研究员',
      level: 120,
      uid: '10029384',
      server: 'CN_OFFICIAL',
      assistant: '凯尔希',
      supports: ['玛恩纳', '史尔特尔'],
      motto: '“保持理智清醒，博士。演习信标全天候在线，欢迎投递应急理智顶剂。”',
      dLat: -0.0031,
      dLng: -0.0044,
      sanity: 120,
      wanted: [1, 7],
      extra: [3, 4],
      isBeacon: true,
      beaconMsg: 'PRTS 本地演习常驻信标 · 点击「查看完整档案」可体验 3D 全息投影与互动动画。',
    },
    {
      id: 'drill_exusiai',
      name: 'Dr.Laterano_Pie',
      title: '拉特兰苹果派品鉴师',
      level: 112,
      uid: '63847291',
      server: 'GLOBAL',
      assistant: '拉普兰德',
      supports: ['银灰', '浊心斯卡蒂'],
      motto: '“Apple Pie! 附近有同城博士线下联机打危机合约吗？”',
      dLat: 0.0062,
      dLng: -0.0014,
      sanity: 110,
      wanted: [5],
      extra: [1, 2, 7],
    },
  ];

  return drills.map((d, idx) => {
    const lat = centerLat + d.dLat;
    const lng = centerLng + d.dLng;
    const dist = Math.round(Math.hypot(d.dLat * 111000, d.dLng * 95000));
    return {
      id: d.id,
      name: d.name,
      title: d.title,
      level: d.level,
      uid: d.uid,
      server: d.server,
      assistant: pickOp(d.assistant, idx),
      sanity: { current: d.sanity, max: 135 },
      motto: d.motto,
      supportOperators: [
        { operator: pickOp(d.supports[0], idx + 1), level: 90, elite: 2, skillLevel: '专精 3' },
        { operator: pickOp(d.supports[1], idx + 2), level: 90, elite: 2, skillLevel: '专精 3' },
      ],
      wantedClues: d.wanted,
      extraClues: d.extra,
      lat,
      lng,
      isCamouflaged: false,
      offsetRadiusMeters: 200,
      beaconBroadcastRadiusKm: 10,
      broadcastVisibility: 'all',
      lastActive: d.isBeacon ? '常驻信标' : '演习在线',
      receivedSanityCount: 12 + idx * 7,
      isOnline: !d.isBeacon,
      isBeacon: d.isBeacon,
      beaconMessage: d.beaconMsg,
      distance: dist,
      isDrillTarget: true,
    };
  });
}
