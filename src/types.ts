export type ServerRegion = 'CN_OFFICIAL' | 'CN_BILIBILI' | 'GLOBAL' | 'JP' | 'KR' | 'TW';

export type OperatorClass =
  | 'Vanguard'
  | 'Guard'
  | 'Sniper'
  | 'Caster'
  | 'Defender'
  | 'Medic'
  | 'Supporter'
  | 'Specialist';

export type ConsoleProfCode =
  | 'PIONEER'
  | 'WARRIOR'
  | 'TANK'
  | 'SNIPER'
  | 'CASTER'
  | 'MEDIC'
  | 'SUPPORT'
  | 'SPECIAL';

export type Faction =
  | 'Rhodes Island'
  | 'Lungmen'
  | 'Kjerag'
  | 'Penguin Logistics'
  | 'Abyssal Hunters'
  | 'Kazimierz'
  | 'Victoria'
  | 'Ursus'
  | 'Sarkaz'
  | 'Rhine Lab'
  | 'Sui'
  | 'Iberia'
  | 'Siracusa'
  | 'Laterano'
  | 'Sami'
  | 'Higashi'
  | 'Minos'
  | 'Yan'
  | 'Leithanien'
  | 'Rim Billiton'
  | 'Bolivar'
  | 'Babel'
  | 'Columbia'
  | 'Aegir'
  | 'Siesta'
  | 'Sargon'
  | 'Independent'
  | 'S.E.E.S.'
  | 'Team Rainbow'
  | 'Monster Hunter'
  | 'Dungeon Meshi';

export interface ConsoleModelRecord {
  key: string;
  asset: string;
  glb: string;
  glbSha256: string;
  model: string;
  form: string;
  person: string;
  name: string;
  nameEn: string | null;
  personName: string;
  alt: boolean;
  rarity: 6 | 5 | 4 | 3 | 2 | 1;
  prof: ConsoleProfCode;
  profZh: string;
  sub: string | null;
  pos: 'MELEE' | 'RANGED' | null;
  code: string | null;
  appellation: string | null;
  usage: string | null;
  desc: string | null;
  region: string | null;
  factions: string[];
  ip: string | null;
  ipId: string | null;
  chapter: string;
  colors: string[];
  variants: number;
}

export interface ConsoleChapterSummary {
  id: string;
  zh: string;
  en: string;
  models: number;
  forms: number;
}

export interface ConsoleRosterSummary {
  models: number;
  forms: number;
  persons: number;
  alternateForms: number;
  formsWithoutModel: string[];
  catalogForms: number;
  byRarity: Record<string, number>;
  byProfession: Record<string, number>;
  byChapter: ConsoleChapterSummary[];
  regions: Record<string, number>;
}

export interface ConsoleRosterData {
  schema: string;
  identityRule: string;
  summary: ConsoleRosterSummary;
  records: ConsoleModelRecord[];
}

export interface Operator {
  id: string;
  name: string;
  cnName: string;
  rarity: 6 | 5 | 4 | 3 | 2 | 1;
  classType: OperatorClass;
  faction: Faction | string;
  avatar: string; // High-res 3D WebP portrait or SVG data URL
  fallbackAvatar?: string; // SVG fallback when portrait cannot load
  color: string;
  quote: string;
  masterySkill?: string;
  moduleLevel?: number;
  // 3D Character Console metadata (present for all 426 modeled operators/forms)
  modelAsset?: string;
  modelKey?: string;
  modelGlb?: string;
  characterFormId?: string;
  personId?: string;
  operatorCode?: string | null;
  chapter?: string;
  isAlter?: boolean;
  collabIp?: string | null;
  has3DModel?: boolean;
}

export interface DoctorProfile {
  id: string;
  name: string;
  title: string;
  level: number;
  uid: string;
  server: ServerRegion;
  assistant: Operator;
  sanity: {
    current: number;
    max: number;
  };
  motto: string;
  supportOperators: {
    operator: Operator;
    level: number;
    elite: number;
    skillLevel: string;
  }[];
  wantedClues: number[];
  extraClues: number[];
  lat: number;
  lng: number;
  jitterLat?: number;
  jitterLng?: number;
  accuracy?: number; // GPS 定位精度半径（米），用于绘制精度圈
  isCamouflaged: boolean;
  offsetRadiusMeters?: number; // Tactical location offset radius in meters (10m ~ 3000m)
  beaconBroadcastRadiusKm?: number; // Tactical beacon broadcast range / visibility radius in KM (e.g. 0.5km ~ 50km)
  broadcastVisibility?: 'all' | 'radius'; // all = 所有人可见(默认); radius = 仅限广播半径内可见
  lastActive: string;
  receivedSanityCount: number;
  isOnline: boolean;
  distance?: number; // In meters, computed at runtime
  /** Persistent beacon (常驻信标) — offline but discoverable. */
  isBeacon?: boolean;
  /** Beacon message left by an offline doctor. */
  beaconMessage?: string;
  /** Simulated drill target (本地战术演习模拟目标) — only when drill mode is active. */
  isDrillTarget?: boolean;
}

export interface RadarFilter {
  radiusKm: number;
  /** 探测半径全域开关（默认开启）。true = 全域扫描，不受公里数限制；false = 按 radiusKm 范围扫描 */
  scanGlobal: boolean;
  server: ServerRegion | 'ALL';
  minLevel: number;
  onlyOnline: boolean;
  hasSupport: boolean;
  lookingForClues: boolean;
}

export interface TacticalInteraction {
  id: string;
  type: 'SANITY' | 'INVITE' | 'CLUE' | 'PING';
  fromDoctorId: string;
  fromDoctorName: string;
  fromAssistantName: string;
  toDoctorId: string;
  timestamp: number;
  message: string;
  details?: any;
}

/** Wire format for an operator (assistant/support) over HTTP + WS. */
export interface WireOperator {
  opId?: string;
  /** Optional 3D console asset ID (roster.json `asset`) for cross-version 3D model resolution. */
  modelAsset?: string;
  /** Optional 3D console unique key (roster.json `key`). */
  modelKey?: string;
  dataUrl?: string;
  name: string;
  cnName: string;
  color: string;
  masterySkill?: string;
}

export interface WireSupport {
  operator: WireOperator;
  level: number;
  elite: number;
  skillLevel: string;
}

/** Light presence pushed over WebSocket (Level 1 realtime). */
export interface LightPresence {
  id: string;
  name: string;
  title: string;
  level: number;
  uid: string;
  server: ServerRegion;
  assistant: WireOperator;
  supportOperators: WireSupport[];
  motto: string;
  wantedClues: number[];
  extraClues: number[];
  lat: number;
  lng: number;
  isCamouflaged: boolean;
  offsetRadiusMeters: number;
  beaconBroadcastRadiusKm: number;
  broadcastVisibility: 'all' | 'radius';
  lastActive: number;
  receivedSanityCount: number;
  isOnline: boolean;
}

/** Fair FIFO queue state pushed by the Presence DO when capacity is full. */
export interface QueueState {
  mode: 'queued' | 'full';
  position?: number;
  totalQueued?: number;
  online: number;
  capacity: number;
  estimatedWaitSec?: number;
  retryAfterSec?: number;
}

/** Messages the Presence WS can push to the client. */
export type PresenceMessage =
  | { type: 'presence:init'; users: LightPresence[]; online?: number; capacity?: number }
  | { type: 'presence:join'; user: LightPresence }
  | { type: 'presence:update'; user: LightPresence }
  | { type: 'presence:leave'; userId: string }
  | { type: 'beacons:init'; beacons: Array<Record<string, unknown>> }
  | { type: 'inbox:deliver'; items: TacticalInteraction[] }
  | {
      type: 'queue:status';
      position: number;
      totalQueued: number;
      online: number;
      capacity: number;
      estimatedWaitSec: number;
    }
  | { type: 'queue:promoted'; online: number; capacity: number }
  | { type: 'queue:full'; online: number; capacity: number; retryAfterSec: number }
  | { type: 'rate:limited'; action: string; retryAfterSec: number; reason?: string };

export interface PromptTemplate {
  id: string;
  title: string;
  description: string;
  tag: string;
  gridSize: '2x2' | '3x3' | '4x4';
  operators: string[];
  prompt: string;
  negativePrompt?: string;
  params: string;
}

export type StageMotionMode = 'idle' | 'run' | 'rig';
export type StageDisplayMode = 'standard' | 'hologram';
