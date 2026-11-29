import type { AbilityId, ModeId, WeaponId } from './constants';

export interface Cosmetics {
  character: number; // starter character index
  hair: number;
  primary: string;
  accent: string;
  skin?: string; // SkinId
}

export interface InputFrame {
  seq: number;
  mx: number; // strafe -1..1
  mz: number; // forward -1..1
  yaw: number;
  pitch: number;
  sprint: boolean;
  block: boolean;
  jh?: boolean; // jump held (variable jump height)
  hh?: boolean; // heavy held (Huss-Smash charge)
  // edge-triggered (true for one frame)
  jump: boolean;
  dash: boolean;
  slide: boolean;
  light: boolean;
  heavy: boolean;
  ab1: boolean;
  ab2: boolean;
  interact: boolean;
}

export type PState = 'idle' | 'run' | 'air' | 'attack' | 'slide' | 'dash' | 'block' | 'stun' | 'dead' | 'charge';

export interface PlayerSnap {
  id: string;
  n: string;
  bot: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number;
  hp: number;
  w: WeaponId;
  r: number; // weapon rarity 0-3
  mv: number; // mastery variant shown on the weapon 0-3
  st: PState;
  an: string; // current attack/ability animation key
  at: number; // time in that animation
  k: number;
  cos: Cosmetics;
  cd1: number; cd2: number; // ability cooldown remaining (only meaningful for self)
  ab: [AbilityId, AbilityId];
  ch: number; // smash charge 0..1
  ct: number; // counter buff time left
  rs: number; // respawn countdown (Second Wind), 0 if none
  lv: number; // lives left (Second Wind)
  ti?: string; // title (humans)
  rk?: number; // rank tier index (humans)
  ro?: 'player' | 'bot' | 'master' | 'dummy'; // role (dojo)
  tm?: number; // team (Team Mayhem)
  em?: string; // emote playing
  et?: number; // seconds into the emote
}

export interface WeaponSnap { id: number; w: WeaponId; x: number; y: number; z: number; r: number; fall?: boolean }
export interface OrbSnap { id: number; x: number; y: number; z: number }
export interface ZoneFx { kind: 'springs'; x: number; z: number; r: number }

export type FxType = 'hit' | 'block' | 'elim' | 'shockwave' | 'blink' | 'slam' | 'tornado' | 'uppercut' | 'grapple' | 'pickup' | 'pad'
  | 'parry' | 'perfect' | 'finisher' | 'smash' | 'rush' | 'breaker' | 'orb' | 'respawn' | 'event' | 'charge' | 'supply' | 'emote' | 'shot' | 'beam';

export interface FxEvent {
  t: FxType;
  x: number; y: number; z: number;
  a?: string; // actor id
  v?: string; // victim id
  d?: number; // damage / power
  w?: WeaponId; // weapon involved
  k?: string; // sub-kind (smash kind, event id, ...)
  msg?: string;
  dx?: number; dz?: number; // direction (beams)
}

export interface ShotSnap { id: number; x: number; y: number; z: number; vx: number; vz: number; k: 'bolt' | 'wave'; o: string }

export interface ActiveEvent { id: string; name: string; left: number }

export interface Snapshot {
  t: number;
  phase: 'countdown' | 'live' | 'ended';
  stage: string; // battle phase label
  timer: number;
  alive: number;
  players: PlayerSnap[];
  weapons: WeaponSnap[];
  orbs: OrbSnap[];
  areas: ZoneFx[];
  events: ActiveEvent[];
  zone: { x: number; z: number; r: number; next: number; shrinkIn: number } | null;
  fx: FxEvent[];
  pr?: ShotSnap[]; // energy projectiles in flight
  teams?: [number, number]; // Team Mayhem scores
  ack: number; // last processed input seq for the receiving player
}

export interface LobbySlot { id: string; name: string; bot: boolean; ready: boolean }

export interface LobbyState {
  mode: ModeId;
  slots: LobbySlot[];
  startsIn: number; // seconds until bots fill and match starts
}

export interface MatchStart { matchId: string; mode: ModeId; you: string }

/** Per-player stats gathered by the server during a match (drive XP, challenges, achievements, mastery). */
export interface MatchStats {
  hits: number; dmg: number; kills: number; finishers: number; parries: number; perfects: number;
  smashHits: number; rushHits: number; airHits: number; maxCombo: number; breakers: number;
  weaponHits: Partial<Record<WeaponId, number>>; weaponKills: Partial<Record<WeaponId, number>>;
  orbs: number; secondWinds: number; supply: number;
}

export interface ProgressSummary {
  xp: number;
  breakdown: [string, number][];
  coins: number;
  levelBefore: number; levelAfter: number;
  rpBefore: number; rpAfter: number;
  achievements: string[]; // newly unlocked ids
  challenges: string[]; // newly completed challenge texts
  mastery: { w: WeaponId; before: number; after: number }[];
  seasonTierBefore: number; seasonTierAfter: number;
}

export interface MatchResult {
  winnerId: string | null;
  winnerName: string;
  placement: number;
  total: number;
  kills: number;
  xp: number;
  coins: number;
  mode: ModeId;
  stats: MatchStats;
  progress?: ProgressSummary;
  podium?: PodiumEntry[];
}

export interface PodiumEntry { id: string; name: string; cos: Cosmetics; w: WeaponId; bot: boolean; place: number; kills: number }

export interface ChallengeState { id: string; progress: number; done: boolean }

export interface Profile {
  id: string;
  token: string;
  name: string;
  level: number;
  xp: number;
  coins: number;
  wins: number;
  kills: number;
  matches: number;
  cosmetics: Cosmetics;
  unlocked: string[];
  // progression (optional for older saves; filled by ensureProfile)
  rp?: number;
  seasonXp?: number;
  mastery?: Partial<Record<WeaponId, number>>;
  achievements?: string[];
  title?: string;
  totals?: Partial<Record<keyof MatchStats, number>>;
  daily?: { key: string; items: ChallengeState[] };
  weekly?: { key: string; items: ChallengeState[] };
  bestCombo?: number;
  creator?: boolean; // the game's creator: everything unlocked
}

export interface PartyState { code: string; leader: string; members: { id: string; name: string; ready: boolean }[] }

export interface LeaderEntry { name: string; rp: number; level: number; wins: number; title?: string; you?: boolean }
