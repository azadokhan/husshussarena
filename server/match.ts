import type { HubIo } from './hub';
import { BOT_EMOTES, EMOTES, SKIN_LIST, type EmoteId } from '../shared/cosmetics';
const BOT_SKINS = SKIN_LIST.filter((k) => !k.creator && k.id !== 'none').map((k) => k.id);
import { TEAM_GOAL, TEAM_NAMES } from '../shared/constants';
import { ABILITIES, BLOCK_DAMAGE_MUL, BLOCK_KNOCK_MUL, MAX_HP, MODES, MOVE, PARRY_WINDOW, RARITIES, ROYALE_TIME, SIM_RATE, SMASH_FULL, SMASH_MIN, TICK_RATE, WEAPONS, WEAPON_LIST, type AbilityId, type AttackDef, type ModeId, type SmashDef, type WeaponId } from '../shared/constants';
import { emptyStats, masteryLevel, masteryVariant } from '../shared/progression';
import { DEMOS, MASTER_NAME, type DemoId, type MasterMode } from '../shared/dojo';
import { MAPS, type MapDef } from '../shared/maps';
import type { ActiveEvent, Cosmetics, FxEvent, InputFrame, MatchResult, MatchStats, OrbSnap, PState, PlayerSnap, Snapshot, WeaponSnap, ZoneFx } from '../shared/types';
import { integrate, insideSolid, raycast, type Body } from './physics';
import { botThink, newBrain, type BotBrain, type Difficulty } from './bots';

export interface Fighter extends Body {
  id: string;
  name: string;
  bot: boolean;
  socketId: string | null;
  profileId: string | null;
  connected: boolean;
  yaw: number; // facing
  hp: number;
  weapon: WeaponId;
  state: PState;
  alive: boolean;
  jumps: number;
  airT: number; jumpBuf: number; jumpCut: boolean; jumped: boolean; momentumT: number;
  dashT: number; dashCd: number; dashX: number; dashZ: number;
  slideT: number;
  stunT: number;
  invulnT: number;
  attack: null | { def: AttackDef; key: string; t: number; hit: Set<string>; kind: 'light' | 'heavy' | 'air' | 'ability' | 'rush' | 'smash'; idx: number; tick?: number; smash?: SmashDef; power?: number; hits?: number; fired?: boolean; carry?: string };
  rarity: number; mv: number; title?: string; rank?: number; mastery: Partial<Record<WeaponId, number>>;
  charging: boolean; charge: number; chargeFull: boolean; blockPrev: boolean; blockStart: number; counterT: number; braceT: number;
  comboOnMe: number; comboOnMeT: number; myCombo: number; myComboT: number;
  lives: number; respawnT: number; lastDmgT: number; stats: MatchStats;
  role: 'player' | 'bot' | 'master' | 'dummy';
  comboIdx: number; comboT: number;
  queued: null | { kind: 'light' | 'heavy'; t: number };
  abilities: [AbilityId, AbilityId];
  cd: [number, number];
  slamming: boolean;
  kills: number;
  placement: number;
  lastHitBy: string | null; lastHitT: number;
  input: InputFrame;
  ack: number;
  cos: Cosmetics;
  brain: BotBrain | null;
  anim: string; animT: number;
  emote: EmoteId | null; emoteT: number;
  team: number; // -1 = free-for-all
}

const emptyInput = (): InputFrame => ({ hh: false, jh: false, seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, sprint: false, block: false, jump: false, dash: false, slide: false, light: false, heavy: false, ab1: false, ab2: false, interact: false });

export interface HumanEntry { socketId: string; profileId: string; name: string; cos: Cosmetics; abilities: [AbilityId, AbilityId]; mastery?: Partial<Record<WeaponId, number>>; title?: string; rank?: number; team?: number }

const BOT_NAMES = ['Kaze', 'Mirai', 'Ren', 'Sora', 'Hikari', 'Daichi', 'Yuki', 'Akira', 'Nao', 'Haru', 'Kai', 'Rin', 'Tora', 'Emi', 'Jun', 'Sei'];
// bots wear brand-palette outfits only
const PALETTE = ['#A8E66A', '#F3F6F2', '#202720', '#A8E66A', '#F3F6F2', '#202720', '#A8E66A', '#F3F6F2'];
const ABIL_IDS = Object.keys(ABILITIES) as AbilityId[];
const ZONE_RADII = [135, 105, 78, 54, 34, 18, 6];
const ZONE_WAIT = [75, 55, 50, 45, 40, 35];
const ZONE_SHRINK = [35, 30, 28, 25, 22, 20];
const rollRarity = (bonus = 0) => { const r = Math.random() - bonus; return r < 0.04 ? 3 : r < 0.17 ? 2 : r < 0.45 ? 1 : 0; };
type WeaponEnt = WeaponSnap & { vy?: number; sup?: boolean };
interface ScheduledEvent { at: number; id: string; name: string; dur: number; stage?: string }
const ROYALE_EVENTS: ScheduledEvent[] = [
  { at: 0, id: 'stage', name: 'Gear Up', dur: 0, stage: 'Gear Up' },
  { at: 100, id: 'supply', name: 'Supply Drop', dur: 0 },
  { at: 150, id: 'frenzy', name: 'Huss Frenzy', dur: 30 },
  { at: 210, id: 'stage', name: 'Skirmish', dur: 0, stage: 'Skirmish' },
  { at: 215, id: 'springs', name: 'Healing Springs', dur: 35 },
  { at: 290, id: 'supply', name: 'Supply Drop', dur: 0 },
  { at: 350, id: 'lowgrav', name: 'Low Gravity', dur: 25 },
  { at: 420, id: 'stage', name: 'Storm Surge', dur: 0, stage: 'Storm Surge' },
  { at: 425, id: 'frenzy', name: 'Huss Frenzy', dur: 30 },
  { at: 480, id: 'supply', name: 'Legendary Drop', dur: 0 },
  { at: 560, id: 'lowgrav', name: 'Low Gravity', dur: 25 },
  { at: 640, id: 'springs', name: 'Healing Springs', dur: 30 },
];
const KO_EVENTS: ScheduledEvent[] = [
  { at: 0, id: 'stage', name: 'Brawl', dur: 0, stage: 'Brawl' },
  { at: 50, id: 'lowgrav', name: 'Low Gravity', dur: 20 },
  { at: 95, id: 'frenzy', name: 'Huss Frenzy', dur: 25 },
  { at: 150, id: 'lowgrav', name: 'Low Gravity', dur: 20 },
];
const SECOND_WIND_UNTIL = 240;

let matchCounter = 0;

export class Match {
  static timeScale = 1; // offline debug slow-motion (photo capture)
  id = `m${++matchCounter}`;
  map: MapDef;
  fighters = new Map<string, Fighter>();
  weapons: WeaponEnt[] = [];
  shots: { id: number; owner: string; x: number; y: number; z: number; vx: number; vz: number; life: number; dmg: number; kb: number; lift: number; r: number; pierce: boolean; hit: Set<string>; k: 'bolt' | 'wave'; bounced?: boolean }[] = [];
  shotSeq = 0;
  tps = SIM_RATE; // measured server tick rate
  private snapSeq = 0;
  private fullSent = new Map<string, number>(); // socketId -> snapSeq of the last full snapshot
  teams: [number, number] = [0, 0];
  teamSpawns: [number, number, number][][] = [[], []];
  orbs: OrbSnap[] = [];
  orbSeq = 0;
  areas: ZoneFx[] = [];
  active: { id: string; name: string; until: number }[] = [];
  schedule: ScheduledEvent[] = [];
  stage = 'Gear Up';
  liveTime = 0;
  lastStand = false;
  // ---- dojo ----
  masterMode: MasterMode = 'idle';
  dummyMode: 'idle' | 'block' = 'idle';
  demo: { id: DemoId; t: number; target: string } | null = null;
  masterAtkT = 0;
  rack: { w: WeaponId; x: number; y: number; z: number; gone: number }[] = [];
  weaponSeq = 0;
  fx: FxEvent[] = [];
  phase: 'countdown' | 'live' | 'ended' = 'countdown';
  timer = 5;
  time = 0;
  tickN = 0;
  placeCounter: number;
  zone: { x: number; z: number; r: number; from: number; to: number; stage: number; t: number } | null = null;
  interval: ReturnType<typeof setInterval> | null = null;
  onEnd: (m: Match, results: Map<string, MatchResult>) => void;

  constructor(public io: HubIo, public mode: ModeId, humans: HumanEntry[], totalSlots: number, public difficulty: Difficulty, onEnd: (m: Match, r: Map<string, MatchResult>) => void) {
    this.onEnd = onEnd;
    this.map = MAPS[MODES[mode].map];
    const spawns = [...this.map.spawns].sort(() => Math.random() - 0.5);
    let si = 0;
    const team = mode === 'mayhem';
    if (team) {
      // each team starts on its own side of the arena
      const sorted = [...this.map.spawns].sort((a, b) => a[0] - b[0]);
      this.teamSpawns = [sorted.slice(0, Math.ceil(sorted.length / 2)), sorted.slice(Math.ceil(sorted.length / 2))];
    }
    const counts = [0, 0];
    const pickTeam = (want?: number) => { const t = want === 0 || want === 1 ? (counts[want] < totalSlots / 2 ? want : 1 - want) : counts[0] <= counts[1] ? 0 : 1; counts[t]++; return t; };
    const spawnFor = (t: number) => (team ? this.teamSpawns[t][counts[t] % this.teamSpawns[t].length] : spawns[si++ % spawns.length]);
    for (const h of humans) {
      const t = team ? pickTeam(h.team) : -1;
      const f = this.addFighter(h.socketId, h.name, false, h.cos, h.abilities, team ? spawnFor(t) : spawns[si++ % spawns.length], h.profileId);
      f.mastery = h.mastery ?? {}; f.title = h.title; f.rank = h.rank; f.team = t;
    }
    let bi = 0;
    while (this.fighters.size < totalSlots) {
      const cos: Cosmetics = { character: bi % 5, hair: (bi * 3) % 5, primary: PALETTE[bi % PALETTE.length], accent: PALETTE[(bi + 3) % PALETTE.length] };
      if (Math.random() < 0.4) cos.skin = BOT_SKINS[Math.floor(Math.random() * BOT_SKINS.length)];
      const abil: [AbilityId, AbilityId] = [ABIL_IDS[bi % 6], ABIL_IDS[(bi + 2) % 6]];
      const t = team ? pickTeam() : -1;
      const bf = this.addFighter(null, `${BOT_NAMES[bi % BOT_NAMES.length]}`, true, cos, abil, team ? spawnFor(t) : spawns[si++ % spawns.length], null);
      bf.team = t;
      bi++;
    }
    this.placeCounter = this.fighters.size;
    // weapons on the floor
    const pool = [...WEAPON_LIST].sort(() => Math.random() - 0.5);
    this.map.weaponSpawns.forEach(([x, y, z], i) => this.weapons.push({ id: ++this.weaponSeq, w: pool[i % pool.length], x, y, z, r: rollRarity() }));
    if (mode === 'royale') this.zone = { x: (Math.random() - 0.5) * 50, z: (Math.random() - 0.5) * 50, r: ZONE_RADII[0], from: ZONE_RADII[0], to: ZONE_RADII[0], stage: 0, t: 0 };
    this.schedule = mode === 'dojo' ? [] : (mode === 'royale' ? ROYALE_EVENTS : KO_EVENTS).map((e) => ({ ...e }));
    this.stage = mode === 'dojo' ? 'Dojo' : this.schedule[0].stage!;
    if (mode === 'dojo') this.setupDojo();
  }

  addFighter(socketId: string | null, name: string, bot: boolean, cos: Cosmetics, abilities: [AbilityId, AbilityId], spawn: [number, number, number], profileId: string | null) {
    const id = bot ? `bot_${this.fighters.size}` : `p_${socketId}`;
    const f: Fighter = {
      id, name, bot, socketId, profileId, connected: !bot,
      x: spawn[0], y: spawn[1], z: spawn[2], vx: 0, vy: 0, vz: 0, grounded: false, onPad: false, wallNx: 0, wallNz: 0, wallT: 9,
      yaw: Math.atan2(spawn[0], spawn[2]), hp: MAX_HP, weapon: 'fists', state: 'idle', alive: true, jumps: 1, airT: 0, jumpBuf: 0, jumpCut: false, jumped: false, momentumT: 0,
      dashT: 0, dashCd: 0, dashX: 0, dashZ: 0, slideT: 0, stunT: 0, invulnT: 0, attack: null, comboIdx: 0, comboT: 0, queued: null,
      abilities, cd: [0, 0], slamming: false, kills: 0, placement: 0, lastHitBy: null, lastHitT: 0,
      input: emptyInput(), ack: 0, cos, brain: bot ? newBrain(this.difficulty) : null, anim: '', animT: 0, emote: null, emoteT: 0, team: -1,
      rarity: 0, mv: 0, mastery: {}, charging: false, charge: 0, chargeFull: false, blockPrev: false, blockStart: -9, counterT: 0, braceT: 0,
      comboOnMe: 0, comboOnMeT: -9, myCombo: 0, myComboT: -9, lives: this.mode === 'royale' ? 1 : 0, respawnT: 0, lastDmgT: -9, stats: emptyStats(), role: bot ? 'bot' : 'player',
    };
    f.input.yaw = f.yaw;
    this.fighters.set(id, f);
    return f;
  }

  start() {
    for (const f of this.fighters.values()) if (f.socketId) this.io.sockets.sockets.get(f.socketId)?.join(this.id);
    // One fixed step per timer callback, plus catch-up when callbacks were late.
    // Never trust the clock alone: on Cloudflare, Date.now()/performance.now() only advance after I/O,
    // so a pure wall-clock accumulator advances the game in bursts there (the "freezes every 2 s" bug).
    const step = 1 / SIM_RATE, stepMs = 1000 / SIM_RATE;
    const t0 = Date.now();
    let ticks = 0, diagAt = t0, diagTicks = 0;
    let last = performance.now(), acc = 0;
    this.interval = setInterval(() => {
      if (Match.timeScale !== 1) {
        // offline photo/debug speed control (browser clock is real here)
        const now = performance.now();
        acc += Math.min(0.25, (now - last) / 1000) * Match.timeScale; last = now;
        let k = 0;
        while (acc >= step && k++ < 30) { this.tick(step); acc -= step; }
        if (k >= 30) acc = 0;
        return;
      }
      const now = Date.now();
      const due = Math.floor((now - t0) / stepMs);
      if (due - ticks > 45) ticks = due - 4; // long stall: drop the backlog instead of fast-forwarding
      let n = Math.max(1, Math.min(4, due - ticks));
      while (n-- > 0) { this.tick(step); ticks++; diagTicks++; }
      if (now - diagAt >= 2000) { this.tps = Math.round((diagTicks * 1000) / (now - diagAt)); diagAt = now; diagTicks = 0; }
    }, stepMs);
  }

  stop() { if (this.interval) clearInterval(this.interval); this.interval = null; }

  humanBySocket(socketId: string) {
    for (const f of this.fighters.values()) if (f.socketId === socketId) return f;
    return null;
  }

  humanByProfile(profileId: string) {
    for (const f of this.fighters.values()) if (!f.bot && f.profileId === profileId) return f;
    return null;
  }

  /** Merge a client input frame. Edge flags are OR-ed so none are lost between ticks. */
  applyInput(f: Fighter, inp: InputFrame) {
    if (typeof inp !== 'object' || inp === null) return;
    const cur = f.input;
    const clamp = (v: unknown) => (typeof v === 'number' && isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
    const len = Math.hypot(clamp(inp.mx), clamp(inp.mz));
    f.input = {
      seq: Number(inp.seq) || 0,
      mx: len > 1 ? clamp(inp.mx) / len : clamp(inp.mx),
      mz: len > 1 ? clamp(inp.mz) / len : clamp(inp.mz),
      yaw: isFinite(inp.yaw) ? inp.yaw : cur.yaw,
      pitch: isFinite(inp.pitch) ? Math.max(-1.4, Math.min(1.4, inp.pitch)) : 0,
      sprint: !!inp.sprint, block: !!inp.block, jh: !!inp.jh, hh: !!inp.hh,
      jump: cur.jump || !!inp.jump, dash: cur.dash || !!inp.dash, slide: cur.slide || !!inp.slide,
      light: cur.light || !!inp.light, heavy: cur.heavy || !!inp.heavy,
      ab1: cur.ab1 || !!inp.ab1, ab2: cur.ab2 || !!inp.ab2, interact: cur.interact || !!inp.interact,
    };
  }

  tick(dt: number) {
    this.time += dt;
    if (this.phase === 'countdown') {
      this.timer -= dt;
      if (this.timer <= 0) { this.phase = 'live'; this.timer = this.mode === 'royale' ? ROYALE_TIME : 300; }
    } else if (this.phase === 'live') {
      this.timer -= dt;
      this.liveTime += dt;
      this.updateZone(dt * (this.stage === 'Storm Surge' || this.lastStand ? 1.5 : 1));
      this.runEvents(dt);
      if (this.timer <= 0) this.finish();
    } else {
      this.timer -= dt;
      if (this.timer <= 0) { this.stop(); return; }
    }

    const live = this.phase !== 'countdown';
    if (this.mode === 'dojo') this.dojoTick(dt);
    for (const f of this.fighters.values()) {
      if (!f.alive) { if (f.respawnT > 0 && (f.respawnT -= dt) <= 0) this.respawn(f); continue; }
      if (f.bot && live && f.brain && (this.mode !== 'dojo' || (f.role === 'master' && this.masterMode === 'spar'))) botThink(f, this, dt);
      this.stepFighter(f, dt, live);
    }
    if (this.shots.length) this.stepShots(dt);
    // broadcast at TICK_RATE while simulating at SIM_RATE
    if (++this.tickN % Math.round(SIM_RATE / TICK_RATE) === 0) { this.broadcast(); this.fx = []; }
  }

  /** Start an emote (cancelled by moving, attacking, jumping or taking a hit). */
  emote(f: Fighter, id: EmoteId) {
    if (!f.alive || f.attack || f.charging || f.stunT > 0 || f.state === 'air' || f.state === 'dash' || f.state === 'slide' || f.state === 'stun') return;
    f.emote = id; f.emoteT = 0;
    this.fx.push({ t: 'emote', x: f.x, y: f.y, z: f.z, a: f.id, k: id });
  }

  private stepFighter(f: Fighter, dt: number, live: boolean) {
    const inp = f.input;
    if (f.emote) {
      f.emoteT += dt;
      if (Math.abs(inp.mx) > 0.1 || Math.abs(inp.mz) > 0.1 || inp.light || inp.heavy || inp.hh || inp.jump || inp.dash || inp.slide || inp.block || inp.ab1 || inp.ab2 || f.stunT > 0 || f.state === 'air' || f.emoteT > EMOTES[f.emote].dur) f.emote = null;
    }
    const fwdX = -Math.sin(inp.yaw), fwdZ = -Math.cos(inp.yaw);
    const rightX = Math.cos(inp.yaw), rightZ = -Math.sin(inp.yaw);
    let wx = fwdX * inp.mz + rightX * inp.mx;
    let wz = fwdZ * inp.mz + rightZ * inp.mx;
    if (!live) { wx = 0; wz = 0; }
    const moving = Math.hypot(wx, wz) > 0.1;
    const wdef = WEAPONS[f.weapon];

    const cdRate = this.isActive('frenzy') ? 2.2 : 1;
    f.dashCd = Math.max(0, f.dashCd - dt * (cdRate > 1 ? 1.6 : 1));
    f.invulnT = Math.max(0, f.invulnT - dt);
    f.comboT = Math.max(0, f.comboT - dt);
    f.counterT = Math.max(0, f.counterT - dt);
    f.cd[0] = Math.max(0, f.cd[0] - dt * cdRate);
    f.cd[1] = Math.max(0, f.cd[1] - dt * cdRate);
    f.animT += dt;
    if (inp.block && !f.blockPrev) f.blockStart = this.time; // parry timing starts when the guard goes up
    f.blockPrev = inp.block;
    if (f.braceT > 0 && (f.braceT -= dt) <= 0) this.braceWhiff(f);

    const canAct = live && f.stunT <= 0 && !f.attack && f.dashT <= 0 && !f.charging;

    // --- actions ---
    if (live && f.stunT <= 0) {
      if (inp.light) f.queued = { kind: 'light', t: 0.25 };
      if (inp.heavy) f.queued = { kind: 'heavy', t: 0.25 };
    }
    if (f.queued) { f.queued.t -= dt; if (f.queued.t <= 0) f.queued = null; }

    // --- Huss-Smash charge: hold heavy; release early for a normal heavy ---
    if (f.charging) {
      f.charge += dt / RARITIES[f.rarity].charge;
      if (!f.chargeFull && f.charge >= SMASH_FULL) { f.chargeFull = true; this.fx.push({ t: 'charge', x: f.x, y: f.y, z: f.z, a: f.id, k: 'full' }); }
      if (!inp.hh || f.charge > SMASH_FULL + 0.8) {
        f.charging = false;
        if (f.charge < SMASH_MIN) this.startAttack(f, 'heavy');
        else this.startSmash(f, Math.min(1, (f.charge - SMASH_MIN) / (SMASH_FULL - SMASH_MIN)));
      }
    }

    if (canAct && inp.interact) this.tryPickup(f);
    if (canAct && inp.ab1 && f.cd[0] <= 0) this.useAbility(f, 0, wx, wz);
    else if (canAct && inp.ab2 && f.cd[1] <= 0) this.useAbility(f, 1, wx, wz);
    else if (live && f.stunT <= 0 && inp.dash && f.dashCd <= 0 && (!f.attack || f.attack.t > f.attack.def.windup + f.attack.def.active)) {
      // dash / air dodge (cancels attack recovery and smash charge)
      f.attack = null; f.charging = false;
      const dx = moving ? wx : fwdX, dz = moving ? wz : fwdZ;
      const l = Math.hypot(dx, dz) || 1;
      f.dashX = dx / l; f.dashZ = dz / l; f.dashT = MOVE.dashTime; f.dashCd = MOVE.dashCooldown; f.invulnT = 0.14;
      if (!f.grounded) f.vy = Math.max(f.vy, 2);
      f.anim = 'dash'; f.animT = 0;
    } else if (canAct && f.queued) {
      const sp = Math.hypot(f.vx, f.vz);
      if (f.queued.kind === 'light' && f.grounded && (sp > 9.2 || f.momentumT > 0)) this.startRush(f);
      else if (f.queued.kind === 'heavy' && inp.hh) { f.charging = true; f.charge = 0; f.chargeFull = false; this.fx.push({ t: 'charge', x: f.x, y: f.y, z: f.z, a: f.id, w: f.weapon }); }
      else this.startAttack(f, f.queued.kind);
      f.queued = null;
    } else if (canAct && inp.slide && f.grounded && f.slideT <= 0 && Math.hypot(f.vx, f.vz) > 4) {
      const l = Math.hypot(f.vx, f.vz);
      f.slideT = MOVE.slideTime; f.vx = (f.vx / l) * MOVE.slideSpeed; f.vz = (f.vz / l) * MOVE.slideSpeed;
      f.anim = 'slide'; f.animT = 0;
    }

    // --- jumping: buffered presses, coyote time, slide-jump, wall jump, double jump ---
    f.airT = f.grounded ? 0 : f.airT + dt;
    if (f.grounded) f.jumped = false;
    if (live && inp.jump) f.jumpBuf = 0.15;
    f.jumpBuf = Math.max(0, f.jumpBuf - dt);
    const coyote = !f.jumped && f.airT < 0.12;
    const inRecovery = !!f.attack && f.attack.kind !== 'smash' && f.attack.t > f.attack.def.windup + f.attack.def.active;
    if (live && f.jumpBuf > 0 && f.stunT <= 0 && !f.charging && (!f.attack || inRecovery) && (f.grounded || coyote || inp.jump)) {
      if (inRecovery) f.attack = null; // jump-cancel recovery
      if (f.dashT > 0) {
        // dash-jump: carry the dash speed into the air
        f.dashT = 0; f.vx = f.dashX * MOVE.sprint * 1.4; f.vz = f.dashZ * MOVE.sprint * 1.4; f.momentumT = 0.6;
      }
      if (f.grounded || coyote) {
        f.jumpBuf = 0; f.jumped = true; f.jumpCut = false; f.jumps = 1;
        if (f.slideT > 0) {
          // slide-jump: long, low leap that keeps the slide speed
          const l = Math.hypot(f.vx, f.vz) || 1;
          f.vx = (f.vx / l) * Math.max(l * 1.12, MOVE.sprint * 1.3); f.vz = (f.vz / l) * Math.max(l * 1.12, MOVE.sprint * 1.3);
          f.vy = MOVE.jump * 0.85; f.momentumT = 0.7; f.anim = 'flip'; f.animT = 0;
        } else f.vy = MOVE.jump;
        f.slideT = 0;
      } else if (f.wallT < 0.2) {
        f.jumpBuf = 0; f.jumped = true; f.jumpCut = true;
        f.vy = MOVE.wallJumpUp; f.vx = f.wallNx * MOVE.wallJumpOut; f.vz = f.wallNz * MOVE.wallJumpOut; f.wallT = 9; f.jumps = 1;
        f.anim = 'walljump'; f.animT = 0; f.momentumT = 0.35;
      } else if (f.jumps > 0) { f.jumpBuf = 0; f.jumped = true; f.jumpCut = false; f.vy = MOVE.doubleJump; f.jumps--; f.anim = 'flip'; f.animT = 0; }
    }
    if (!f.grounded && this.isActive('lowgrav')) f.vy += MOVE.gravity * 0.5 * dt;
    // variable jump height: releasing early cuts the rise; snappier fall, slight apex hang
    if (!f.grounded && f.stunT <= 0) {
      if (!inp.jh && !f.jumpCut && f.vy > 3 && f.jumped) { f.vy *= 0.5; f.jumpCut = true; }
      if (f.vy < 0) f.vy -= MOVE.gravity * 0.6 * dt;
      else if (f.vy < 2.5 && inp.jh) f.vy += MOVE.gravity * 0.3 * dt;
      // wall slide: pushing into a wall slows the fall and keeps the wall-jump window open
      if (f.wallT < 0.1 && f.vy < -4 && moving && wx * -f.wallNx + wz * -f.wallNz > 0.3) f.vy = -4;
    }

    // --- horizontal velocity ---
    if (f.stunT > 0) {
      f.stunT -= dt;
      const fr = f.grounded ? 6 : 0.6;
      f.vx -= f.vx * Math.min(1, fr * dt); f.vz -= f.vz * Math.min(1, fr * dt);
    } else if (f.dashT > 0) {
      f.dashT -= dt;
      f.vx = f.dashX * MOVE.dashSpeed; f.vz = f.dashZ * MOVE.dashSpeed;
      if (!f.grounded) f.vy = Math.max(f.vy, 0);
      if (f.dashT <= 0) { const exit = MOVE.sprint * 1.15 * wdef.moveMul; f.vx = f.dashX * exit; f.vz = f.dashZ * exit; f.momentumT = 0.35; }
    } else if (f.slideT > 0) {
      f.slideT -= dt;
      f.vx -= f.vx * 1.6 * dt; f.vz -= f.vz * 1.6 * dt;
    } else {
      let speed = (inp.sprint ? MOVE.sprint : MOVE.walk) * wdef.moveMul;
      if (inp.block && f.grounded) speed *= 0.35;
      if (f.attack) speed *= f.attack.kind === 'ability' ? 0.5 : 0.25;
      if (f.charging) speed *= 0.4;
      if (this.map.water && f.y < 0.3 && Math.abs(f.x - this.map.water.x) < this.map.water.w / 2) speed *= 0.6;
      f.momentumT = Math.max(0, f.momentumT - dt);
      const cur = Math.hypot(f.vx, f.vz);
      // keep extra speed from dashes/slide-jumps for a moment instead of snapping back to run speed
      if (moving && cur > speed && (f.momentumT > 0 || !f.grounded)) speed = Math.max(speed, cur - (f.grounded ? 14 : 4) * dt);
      const tx = wx * speed, tz = wz * speed;
      let accel = f.grounded ? MOVE.accelGround : MOVE.accelAir;
      if (moving && cur > 1 && (f.vx * wx + f.vz * wz) / cur < -0.2) accel *= 1.8; // skid turn
      if (!f.grounded && moving) accel *= 1.4; // a touch more air control
      const dvx = tx - f.vx, dvz = tz - f.vz;
      const dl = Math.hypot(dvx, dvz);
      const maxDv = (moving || f.grounded ? accel : 0) * dt;
      if (dl > 0 && maxDv > 0) { const k = Math.min(1, maxDv / dl); f.vx += dvx * k; f.vz += dvz * k; }
    }

    // --- attack progression ---
    if (f.attack) this.stepAttack(f, dt);

    const wasAir = !f.grounded;
    const prevVy = f.vy;
    integrate(f, this.map, dt, wx, wz);
    if (f.onPad && f.vy <= 0.5) { f.vy = 22; f.jumps = 1; this.fx.push({ t: 'pad', x: f.x, y: f.y, z: f.z }); }
    if (f.grounded) f.jumps = 1;
    if (f.grounded && wasAir && f.slamming) this.slamImpact(f);
    if (f.grounded && wasAir && prevVy < -8) { f.anim = 'land'; f.animT = 0; }

    // facing
    if (f.attack || inp.block || f.charging || f.brain) {
      if (f.attack || inp.block || f.charging) f.yaw = lerpAngle(f.yaw, inp.yaw, Math.min(1, dt * 25));
      else if (moving) f.yaw = lerpAngle(f.yaw, Math.atan2(-wx, -wz), Math.min(1, dt * 14));
    } else if (moving) f.yaw = lerpAngle(f.yaw, Math.atan2(-wx, -wz), Math.min(1, dt * 14));

    // state for animation
    f.state = f.stunT > 0 ? 'stun' : f.dashT > 0 ? 'dash' : f.slideT > 0 ? 'slide' : f.charging ? 'charge' : f.attack ? 'attack' : f.braceT > 0 ? 'block' : inp.block && live ? 'block' : !f.grounded ? 'air' : Math.hypot(f.vx, f.vz) > 0.8 ? 'run' : 'idle';

    if (this.mode === 'dojo' && f.hp < MAX_HP && this.time - f.lastDmgT > (f.role === 'dummy' ? 1.2 : 2.5)) f.hp = Math.min(MAX_HP, f.hp + 60 * dt);
    // recovery: out-of-combat regen, health orbs, healing springs (comeback tools)
    if (this.mode === 'royale' && this.phase === 'live' && f.hp < MAX_HP) {
      if (!this.lastStand && this.time - f.lastDmgT > 6) f.hp = Math.min(MAX_HP, f.hp + 4 * dt);
      for (const a of this.areas) if (Math.hypot(f.x - a.x, f.z - a.z) < a.r) f.hp = Math.min(MAX_HP, f.hp + 8 * dt);
      for (let i = this.orbs.length - 1; i >= 0; i--) {
        const o = this.orbs[i];
        if (Math.hypot(o.x - f.x, o.z - f.z) < 1.7 && Math.abs(o.y - f.y) < 2.2) {
          f.hp = Math.min(MAX_HP, f.hp + 35); f.stats.orbs++; this.orbs.splice(i, 1);
          this.fx.push({ t: 'orb', x: o.x, y: o.y, z: o.z, a: f.id });
        }
      }
    }
    // hazards
    if (f.y < this.map.killY) this.eliminate(f, f.lastHitBy && this.time - f.lastHitT < 8 ? f.lastHitBy : null, 'fell');
    if (this.zone && this.phase === 'live' && Math.hypot(f.x - this.zone.x, f.z - this.zone.z) > this.zone.r) {
      this.damage(f, (2 + this.zone.stage * 2) * dt, null);
    }

    // clear edge inputs
    inp.jump = inp.dash = inp.slide = inp.light = inp.heavy = inp.ab1 = inp.ab2 = inp.interact = false;
    f.ack = inp.seq;
  }

  private startAttack(f: Fighter, kind: 'light' | 'heavy') {
    const w = WEAPONS[f.weapon];
    let def: AttackDef, key: string, idx = 0, k: 'light' | 'heavy' | 'air' = kind;
    if (!f.grounded && kind === 'light') { def = w.air; key = 'air'; k = 'air'; }
    else if (kind === 'heavy') { def = w.heavy; key = 'heavy'; }
    else {
      idx = f.comboT > 0 && f.comboIdx < w.light.length ? f.comboIdx : 0;
      def = w.light[idx]; key = `light${idx}`;
    }
    f.yaw = f.input.yaw;
    f.attack = { def, key, t: 0, hit: new Set(), kind: k, idx };
    f.anim = key; f.animT = 0;
    const lunge = kind === 'heavy' ? (f.weapon === 'katana' ? 16 : f.weapon === 'spear' || f.weapon === 'rapier' ? 11 : 5) : 3;
    if (f.grounded) { f.vx += -Math.sin(f.yaw) * lunge; f.vz += -Math.cos(f.yaw) * lunge; }
  }

  /** Rush attack: light attack out of a sprint/dash closes distance with a lunging strike. */
  private startRush(f: Fighter) {
    const l0 = WEAPONS[f.weapon].light[0];
    const def: AttackDef = { windup: 0.05, active: 0.2, recovery: 0.32, range: l0.range + 0.4, arc: Math.min(Math.PI, l0.arc * 1.2 + 0.2), damage: Math.round(l0.damage * 1.5 + 4), knockback: 9, lift: 3 };
    f.yaw = f.input.yaw;
    f.attack = { def, key: 'rush', t: 0, hit: new Set(), kind: 'rush', idx: 0 };
    f.anim = 'rush'; f.animT = 0;
    this.fx.push({ t: 'rush', x: f.x, y: f.y, z: f.z, a: f.id, w: f.weapon });
  }

  /** Huss-Smash: the weapon's charged special. power 0..1 scales damage. */
  private startSmash(f: Fighter, power: number) {
    const sm = WEAPONS[f.weapon].smash;
    const active = sm.kind === 'overload' ? 1.0 : sm.kind === 'iaido' ? 0.18 : sm.kind === 'pierce' ? 0.28 : sm.kind === 'cyclone' ? (sm.hits ?? 3) * 0.13 : sm.kind === 'flurry' ? (sm.hits ?? 6) * 0.07 : sm.kind === 'vortex' ? 0.42 : sm.kind === 'counter' ? 0.05 : 0.12;
    const def: AttackDef = { windup: sm.kind === 'counter' ? 0.02 : sm.kind === 'railgun' ? 0.3 : sm.kind === 'overload' ? 0.22 : 0.1, active, recovery: 0.42, range: sm.range, arc: Math.PI, damage: sm.damage, knockback: sm.knockback, lift: sm.lift };
    f.yaw = f.input.yaw;
    f.attack = { def, key: 'smash', t: 0, hit: new Set(), kind: 'smash', idx: 0, smash: sm, power, hits: 0 };
    f.anim = `smash_${sm.kind}`; f.animT = 0;
    if (sm.kind === 'counter') { f.braceT = 0.6; f.attack = null; f.anim = 'brace'; }
    if (sm.kind === 'rising') { f.vy = 14; f.grounded = false; }
    if (sm.kind === 'iaido') f.invulnT = Math.max(f.invulnT, active + 0.12);
    this.fx.push({ t: 'smash', x: f.x, y: f.y, z: f.z, a: f.id, w: f.weapon, k: sm.kind, d: Math.round(power * 100) });
  }

  private smashScale(f: Fighter) { return 0.65 + 0.35 * (f.attack?.power ?? 1); }

  private stepAttack(f: Fighter, dt: number) {
    const a = f.attack!;
    a.t += dt;
    const d = a.def;
    const fxv = -Math.sin(f.yaw), fzv = -Math.cos(f.yaw);
    if (a.kind === 'rush' && a.t < d.windup + d.active) { f.vx = fxv * 20; f.vz = fzv * 20; }
    const shot = WEAPONS[f.weapon].shot;
    const firing = shot && a.kind !== 'smash' && a.kind !== 'rush' && a.kind !== 'ability' ? (a.kind === 'heavy' ? shot.heavy : shot.light) : undefined;
    if (firing && a.t >= d.windup && !a.fired) { a.fired = true; this.fireShot(f, firing, d); }
    const pureRanged = firing === 'bolt' || firing === 'beam' || firing === 'rail';
    if (a.kind === 'smash' && a.smash) this.stepSmash(f, a, dt, fxv, fzv);
    else if (!pureRanged && a.t >= d.windup && a.t <= d.windup + d.active) {
      if (a.kind === 'ability' && a.key === 'tornado') {
        a.tick = (a.tick ?? 0) - dt;
        if (a.tick <= 0) { a.hit.clear(); a.tick = 0.2; }
      }
      this.hitCone(f, d, a.hit, a.kind === 'rush' ? 'rush' : a.kind === 'heavy' ? 'heavy' : 'light');
      if (a.kind === 'heavy' && f.weapon === 'hammer' && f.grounded && a.t - dt < d.windup) this.fx.push({ t: 'slam', x: f.x, y: f.y, z: f.z, a: f.id });
    }
    if (a.t >= d.windup + d.active + d.recovery) {
      if (a.kind === 'light') { f.comboIdx = a.idx + 1; f.comboT = WEAPONS[f.weapon].comboWindow; }
      else { f.comboIdx = 0; }
      f.attack = null;
    }
  }

  private stepSmash(f: Fighter, a: NonNullable<Fighter['attack']>, dt: number, fx: number, fz: number) {
    const sm = a.smash!, d = a.def, sc = this.smashScale(f);
    const inActive = a.t >= d.windup && a.t <= d.windup + d.active;
    const dmg = sm.damage * sc, kb = sm.knockback * sc;
    switch (sm.kind) {
      case 'overload': {
        if (inActive) {
          f.yaw = lerpAngle(f.yaw, f.input.yaw, Math.min(1, dt * 6)); // the beam follows your aim
          f.vx *= 0.8; f.vz *= 0.8;
          a.tick = (a.tick ?? 0) - dt;
          if (a.tick <= 0) { a.tick = d.active / (sm.hits ?? 8); this.beam(f, sm.range, dmg, kb, sm.lift, 0.75, 'overload', 'smash'); }
        }
        break;
      }
      case 'crescent': {
        if (a.t >= d.windup && !a.fired) {
          a.fired = true;
          for (const off of [-0.32, 0, 0.32]) this.spawnShot(f, 'wave', f.yaw + off, 30, 0.6, dmg, kb, sm.lift, 1.3, true);
          this.fx.push({ t: 'shot', x: f.x, y: f.y + 1.1, z: f.z, a: f.id, w: f.weapon, k: 'crescent' });
        }
        break;
      }
      case 'railgun': {
        if (a.t >= d.windup && !a.fired) { a.fired = true; this.beam(f, sm.range, dmg, kb, sm.lift, 0.9, 'railgun', 'smash'); f.vx += fx * -9; f.vz += fz * -9; }
        break;
      }
      case 'iaido': case 'pierce': {
        if (inActive) {
          const v = (sm.dash ?? 7) / d.active;
          f.vx = fx * v; f.vz = fz * v; f.vy = Math.max(f.vy, 0);
          this.hitCone(f, { ...d, range: sm.range, arc: 1.6, damage: dmg, knockback: kb, lift: sm.lift }, a.hit, 'smash');
          if (sm.kind === 'pierce' && a.carry) { const c = this.fighters.get(a.carry); if (c && c.alive) { c.x = f.x + fx * 1.3; c.z = f.z + fz * 1.3; c.vx = f.vx; c.vz = f.vz; c.stunT = Math.max(c.stunT, 0.3); } }
        } else if (a.t > d.windup + d.active && !a.fired) { a.fired = true; f.vx *= 0.25; f.vz *= 0.25; }
        break;
      }
      case 'cyclone': case 'flurry': {
        if (inActive) {
          const n = sm.hits ?? 3, per = d.active / n;
          const idx = Math.floor((a.t - d.windup) / per);
          if (idx > (a.hits ?? 0) - 1) { a.hits = idx + 1; a.hit.clear(); }
          const arc = sm.kind === 'cyclone' ? Math.PI : 0.35;
          if (sm.kind === 'cyclone') { f.vx = fx * 5; f.vz = fz * 5; }
          this.hitCone(f, { ...d, range: sm.range, arc, damage: dmg, knockback: kb * (idx === n - 1 ? 1.8 : 0.4), lift: idx === n - 1 ? sm.lift + 3 : 1 }, a.hit, 'smash');
        }
        break;
      }
      case 'vortex': {
        if (inActive) {
          for (const t of this.fighters.values()) {
            if (t === f || !t.alive || this.sameTeam(f, t)) continue;
            const dx = f.x - t.x, dz = f.z - t.z, dd = Math.hypot(dx, dz);
            if (dd < sm.range && dd > 1.2 && Math.abs(t.y - f.y) < 3) { t.vx = (dx / dd) * 16; t.vz = (dz / dd) * 16; t.stunT = Math.max(t.stunT, 0.15); t.charging = false; }
          }
        } else if (a.t > d.windup + d.active && !a.fired) { a.fired = true; this.radialHit(f, 3.2, dmg, kb, sm.lift, a.hit, false); }
        break;
      }
      default: {
        if (a.t >= d.windup && !a.fired) {
          a.fired = true;
          if (sm.kind === 'quake' || sm.kind === 'nova') this.radialHit(f, sm.range, dmg, kb, sm.lift, a.hit, true);
          else if (sm.kind === 'gust') this.hitCone(f, { ...d, range: sm.range, arc: 0.8, damage: dmg, knockback: kb, lift: sm.lift }, a.hit, 'smash');
          else if (sm.kind === 'chain') {
            let best: Fighter | null = null, bd = sm.range + 0.5;
            for (const t of this.fighters.values()) {
              if (t === f || !t.alive || Math.abs(t.y - f.y) > 2.5) continue;
              const dx = t.x - f.x, dz = t.z - f.z, dd = Math.hypot(dx, dz);
              if (dd < bd && (dx * fx + dz * fz) / (dd || 1) > 0.94) { bd = dd; best = t; }
            }
            if (best) { const l = bd || 1; this.applyHit(f, best, dmg, kb, sm.lift, (best.x - f.x) / l, (best.z - f.z) / l, 'smash'); best.stunT = Math.max(best.stunT, 0.8); }
          } else {
            // burst / cleave / rising: big frontal arc
            const arc = sm.kind === 'cleave' ? 1.9 : 1.05;
            this.hitCone(f, { ...d, range: sm.range, arc, damage: dmg, knockback: kb, lift: sm.lift }, a.hit, 'smash');
          }
        }
      }
    }
  }

  /** Energy weapons: fire what a light/air/heavy attack shoots. */
  private fireShot(f: Fighter, kind: 'bolt' | 'beam' | 'wave' | 'rail', d: AttackDef) {
    if (kind === 'bolt') { this.spawnShot(f, 'bolt', f.yaw, 55, 0.42, d.damage, d.knockback, d.lift, 0.35, false); this.fx.push({ t: 'shot', x: f.x, y: f.y + 1.1, z: f.z, a: f.id, w: f.weapon, k: 'bolt' }); }
    else if (kind === 'wave') { this.spawnShot(f, 'wave', f.yaw, 26, 0.55, d.damage, d.knockback, d.lift, 1.1, true); this.fx.push({ t: 'shot', x: f.x, y: f.y + 1.1, z: f.z, a: f.id, w: f.weapon, k: 'wave' }); }
    else this.beam(f, d.range, d.damage, d.knockback, d.lift, kind === 'rail' ? 0.6 : 0.5, kind === 'rail' ? 'rail' : 'ray', 'heavy');
  }

  private spawnShot(f: Fighter, k: 'bolt' | 'wave', yaw: number, speed: number, life: number, dmg: number, kb: number, lift: number, r: number, pierce: boolean) {
    const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    this.shots.push({ id: ++this.shotSeq, owner: f.id, x: f.x + dx * 0.8, y: f.y + 1.15, z: f.z + dz * 0.8, vx: dx * speed, vz: dz * speed, life, dmg: dmg * RARITIES[f.rarity].mul, kb, lift, r, pierce, hit: new Set([f.id]), k });
  }

  /** A guard raised right before impact (parry window) reflects energy back. */
  private parries(t: Fighter, dirX: number, dirZ: number) {
    if (t.state !== 'block') return false;
    const facing = -Math.sin(t.yaw) * -dirX + -Math.cos(t.yaw) * -dirZ;
    return facing > 0.2 && this.time - t.blockStart <= PARRY_WINDOW + 0.06;
  }

  private stepShots(dt: number) {
    for (const p of this.shots) {
      p.life -= dt;
      if (p.life <= 0) continue;
      const sp = Math.hypot(p.vx, p.vz) || 1, step = sp * dt;
      const wall = raycast(this.map, p.x, p.y, p.z, p.vx / sp, 0, p.vz / sp, step);
      if (wall !== null) { p.life = 0; this.fx.push({ t: 'shot', x: p.x + (p.vx / sp) * wall, y: p.y, z: p.z + (p.vz / sp) * wall, k: 'impact' }); continue; }
      p.x += p.vx * dt; p.z += p.vz * dt;
      const shooter = this.fighters.get(p.owner);
      for (const t of this.fighters.values()) {
        if (!t.alive || p.hit.has(t.id) || (shooter && this.sameTeam(shooter, t))) continue;
        if (Math.hypot(t.x - p.x, t.z - p.z) > MOVE.radius + p.r || p.y < t.y - 0.3 || p.y > t.y + 2.2) continue;
        p.hit.add(t.id);
        const dirX = p.vx / sp, dirZ = p.vz / sp;
        if (t.invulnT > 0 && t.dashT > 0) { t.dashCd = 0; t.counterT = Math.max(t.counterT, 1.0); t.stats.perfects++; this.fx.push({ t: 'perfect', x: t.x, y: t.y + 1.1, z: t.z, a: t.id }); continue; }
        if (this.parries(t, dirX, dirZ) && !p.bounced) {
          // DEFLECT: the shot flies back at whoever fired it
          const o = this.fighters.get(p.owner);
          let bx = -dirX, bz = -dirZ;
          if (o && o.alive) { const ox = o.x - t.x, oz = o.z - t.z, ol = Math.hypot(ox, oz) || 1; bx = ox / ol; bz = oz / ol; }
          p.vx = bx * sp * 1.15; p.vz = bz * sp * 1.15; p.owner = t.id; p.bounced = true; p.life = Math.max(p.life, 0.6); p.hit = new Set([t.id]); p.dmg *= 1.3;
          t.counterT = Math.max(t.counterT, 1.0); t.stats.parries++;
          this.fx.push({ t: 'parry', x: t.x, y: t.y + 1.1, z: t.z, a: t.id, v: o?.id, k: 'deflect' });
          break;
        }
        const att = this.fighters.get(p.owner);
        if (att) this.applyHit(att, t, p.dmg, p.kb, p.lift, dirX, dirZ, p.k === 'wave' ? 'heavy' : 'shot');
        if (!p.pierce) { p.life = 0; break; }
      }
    }
    this.shots = this.shots.filter((p) => p.life > 0);
  }

  /** Instant energy line (ray beam, rail shot, overload tick). Pierces; a parry reflects it at the shooter. */
  private beam(f: Fighter, len: number, dmg: number, kb: number, lift: number, width: number, kind: string, tag: string, bounce = false) {
    const fx = -Math.sin(f.yaw), fz = -Math.cos(f.yaw), oy = f.y + 1.15;
    const wall = raycast(this.map, f.x, oy, f.z, fx, 0, fz, len);
    let L = wall ?? len;
    const hits: { t: Fighter; along: number }[] = [];
    for (const t of this.fighters.values()) {
      if (t === f || !t.alive || this.sameTeam(f, t)) continue;
      const dx = t.x - f.x, dz = t.z - f.z, along = dx * fx + dz * fz;
      if (along < 0 || along > L + MOVE.radius) continue;
      if (Math.abs(dx * fz - dz * fx) > width + MOVE.radius || Math.abs(t.y + 1 - oy) > 1.5) continue;
      hits.push({ t, along });
    }
    hits.sort((a, b) => a.along - b.along);
    for (const { t, along } of hits) {
      if (t.invulnT > 0 && t.dashT > 0) { t.dashCd = 0; t.counterT = Math.max(t.counterT, 1.0); t.stats.perfects++; this.fx.push({ t: 'perfect', x: t.x, y: t.y + 1.1, z: t.z, a: t.id }); continue; }
      if (!bounce && this.parries(t, fx, fz)) {
        L = along;
        t.counterT = Math.max(t.counterT, 1.0); t.stats.parries++;
        this.fx.push({ t: 'parry', x: t.x, y: t.y + 1.1, z: t.z, a: t.id, v: f.id, k: 'deflect' });
        const yaw = t.yaw; t.yaw = Math.atan2(-(f.x - t.x), -(f.z - t.z));
        this.beam(t, len, dmg * 1.2, kb, lift, width, kind, tag, true);
        t.yaw = yaw;
        break;
      }
      this.applyHit(f, t, dmg, kb, lift, fx, fz, tag);
    }
    this.fx.push({ t: 'beam', x: f.x + fx * 0.7, y: oy, z: f.z + fz * 0.7, a: f.id, w: f.weapon, d: r2(L), k: kind, dx: r2(fx), dz: r2(fz) });
  }

  /** Area hit around a fighter. aoe = cannot be blocked or parried (dodge or jump it). */
  private radialHit(f: Fighter, range: number, dmg: number, kb: number, lift: number, hitSet: Set<string>, aoe: boolean) {
    for (const t of this.fighters.values()) {
      if (t === f || !t.alive || hitSet.has(t.id) || this.sameTeam(f, t)) continue;
      const dx = t.x - f.x, dz = t.z - f.z, d = Math.hypot(dx, dz);
      if (d > range || Math.abs(t.y - f.y) > (aoe ? 1.2 : 2.5)) continue; // airborne fighters dodge ground quakes
      hitSet.add(t.id);
      const fall = 1 - (d / range) * 0.45;
      this.applyHit(f, t, dmg * fall, kb * fall, lift, dx / (d || 1), dz / (d || 1), aoe ? 'smashAoE' : 'smash');
    }
  }

  private braceWhiff(f: Fighter) {
    // Iron Wall expired without being hit: small strike
    this.hitConeCustom(f, 2.4, 70, (t, dx, dz) => this.applyHit(f, t, 12, 8, 3, dx, dz, 'smash'));
  }

  /** Server-side hit detection: swing cone (range + half-angle) against target cylinders, height-checked. */
  private hitCone(f: Fighter, d: AttackDef, hitSet: Set<string>, tag = 'light') {
    const fx = -Math.sin(f.yaw), fz = -Math.cos(f.yaw);
    for (const t of this.fighters.values()) {
      if (t === f || !t.alive || hitSet.has(t.id) || this.sameTeam(f, t)) continue;
      const dx = t.x - f.x, dz = t.z - f.z, dy = t.y - f.y;
      if (Math.abs(dy) > 1.9) continue;
      const dist = Math.hypot(dx, dz);
      if (dist > d.range + MOVE.radius) continue;
      if (dist > 0.6) {
        const cos = (dx * fx + dz * fz) / dist;
        const ang = Math.acos(Math.max(-1, Math.min(1, cos))) - Math.atan(MOVE.radius / dist);
        if (ang > d.arc) continue;
      }
      hitSet.add(t.id);
      if (t.invulnT > 0 && t.dashT > 0) {
        // perfect dodge: dashed through an active hitbox
        t.dashCd = 0; t.counterT = Math.max(t.counterT, 1.0); t.stats.perfects++;
        this.fx.push({ t: 'perfect', x: t.x, y: t.y + 1.1, z: t.z, a: t.id, v: f.id });
        continue;
      }
      const l = dist || 1;
      if (f.attack?.smash?.kind === 'pierce' && !f.attack.carry) f.attack.carry = t.id;
      this.applyHit(f, t, d.damage, d.knockback, d.lift, dx / l, dz / l, tag);
    }
  }

  /** Team Mayhem: allies can't hurt each other. */
  sameTeam(a: Fighter, b: Fighter) { return a !== b && a.team >= 0 && a.team === b.team; }

  applyHit(att: Fighter, vic: Fighter, dmg: number, knock: number, lift: number, dirX: number, dirZ: number, tag = 'light') {
    if (vic.invulnT > 0 || !vic.alive || this.sameTeam(att, vic)) return;
    // Iron Wall counter
    if (vic.braceT > 0) {
      vic.braceT = 0;
      const sm = WEAPONS[vic.weapon].smash;
      this.fx.push({ t: 'parry', x: vic.x, y: vic.y + 1.1, z: vic.z, a: vic.id, v: att.id, k: 'counter' });
      vic.stats.parries++;
      this.applyHit(vic, att, sm.damage * RARITIES[vic.rarity].mul, sm.knockback, sm.lift, -dirX, -dirZ, 'smash');
      return;
    }
    dmg *= RARITIES[att.rarity].mul;
    if (att.counterT > 0) dmg *= att.weapon === 'rapier' ? 2.2 : 1.35;
    if (this.lastStand) dmg *= 1.25;
    if (this.mode === 'knockout') knock *= 1 + (MAX_HP - vic.hp) / 45;
    if (this.mode === 'dojo' && vic.role === 'dummy') knock *= 0.25; // dummies stay in reach so combos connect
    const facing = -Math.sin(vic.yaw) * -dirX + -Math.cos(vic.yaw) * -dirZ;
    const unblockable = tag === 'smashAoE';
    const guarding = !unblockable && vic.state === 'block' && facing > 0.2;
    if (guarding && this.time - vic.blockStart <= PARRY_WINDOW) {
      // PARRY: no damage, attacker staggered, defender gets a counter window
      att.stunT = 0.75; att.attack = null; att.charging = false;
      att.vx = dirX * 6; att.vz = dirZ * 6;
      vic.counterT = vic.weapon === 'rapier' ? 2 : 1.2; vic.stats.parries++;
      this.fx.push({ t: 'parry', x: vic.x, y: vic.y + 1.1, z: vic.z, a: vic.id, v: att.id });
      return;
    }
    let tagOut = tag;
    if (guarding) {
      const breaker = WEAPONS[att.weapon].cls === 'Heavy' && (tag === 'heavy' || tag === 'smash');
      if (breaker) { dmg *= 0.6; knock *= 0.7; vic.stunT = 0.55; tagOut = 'guardbreak'; }
      else { dmg *= WEAPONS[vic.weapon].blockMul ?? BLOCK_DAMAGE_MUL; knock *= BLOCK_KNOCK_MUL; lift = 0; }
      this.fx.push({ t: 'block', x: vic.x, y: vic.y + 1.1, z: vic.z, a: att.id, v: vic.id, k: breaker ? 'break' : undefined });
    } else {
      // combo scaling: each consecutive hit stuns a little less; 9+ triggers a breaker
      vic.comboOnMe = this.time - vic.comboOnMeT < 1.4 ? vic.comboOnMe + 1 : 1;
      vic.comboOnMeT = this.time;
      const scale = Math.max(0.4, 1 - (vic.comboOnMe - 1) * 0.07);
      vic.stunT = Math.min(0.9, (0.16 + Math.abs(knock) * 0.02) * (WEAPONS[att.weapon].stunMul ?? 1) * scale);
      vic.attack = null; vic.slideT = 0; vic.dashT = 0; vic.charging = false;
      att.myCombo = this.time - att.myComboT < 1.5 ? att.myCombo + 1 : 1;
      att.myComboT = this.time;
      att.stats.maxCombo = Math.max(att.stats.maxCombo, att.myCombo);
      if (!vic.grounded) att.stats.airHits++;
    }
    // finisher: heavy / smash / rush blows that would end a fighter (or execute a nearly-dead one)
    const heavyish = tag === 'heavy' || tag === 'smash' || tag === 'smashAoE' || tag === 'rush';
    let finisher = false;
    if (this.mode === 'royale' && heavyish && !guarding && (vic.hp - dmg <= 0 || vic.hp <= 12)) { dmg = Math.max(dmg, vic.hp + 1); finisher = true; }
    if (!guarding) this.fx.push({ t: finisher ? 'finisher' : 'hit', x: vic.x, y: vic.y + 1.1, z: vic.z, a: att.id, v: vic.id, d: Math.round(dmg), w: att.weapon, k: tagOut });
    vic.vx = dirX * knock; vic.vz = dirZ * knock;
    vic.vy = vic.grounded && lift < 0 ? 2 : lift;
    vic.lastHitBy = att.id; vic.lastHitT = this.time;
    att.stats.hits++; att.stats.dmg += Math.round(Math.min(dmg, vic.hp + 0)); att.stats.weaponHits[att.weapon] = (att.stats.weaponHits[att.weapon] ?? 0) + 1;
    if (tag === 'smash' || tag === 'smashAoE') att.stats.smashHits++;
    if (tag === 'rush') att.stats.rushHits++;
    if (finisher) att.stats.finishers++;
    this.damage(vic, dmg, att);
    if (vic.alive && vic.comboOnMe >= 9) {
      vic.comboOnMe = 0; vic.invulnT = 0.8; vic.stunT = 0; vic.stats.breakers++;
      for (const t of this.fighters.values()) {
        if (t === vic || !t.alive) continue;
        const dx = t.x - vic.x, dz = t.z - vic.z, dd = Math.hypot(dx, dz);
        if (dd < 3.5) { t.vx = (dx / (dd || 1)) * 14; t.vz = (dz / (dd || 1)) * 14; t.vy = 5; t.stunT = 0.35; t.attack = null; }
      }
      this.fx.push({ t: 'breaker', x: vic.x, y: vic.y + 1, z: vic.z, a: vic.id });
    }
  }

  private damage(f: Fighter, amount: number, by: Fighter | null) {
    if (!f.alive) return;
    f.emote = null; if (f.brain) f.brain.emoteHold = 0;
    f.lastDmgT = this.time;
    if (this.mode === 'knockout') { f.hp = Math.max(0, f.hp - amount); return; } // HP = knockback resistance
    if (this.mode === 'dojo') {
      // nobody is eliminated in the dojo; the Master yields when beaten in a spar
      f.hp = Math.max(1, f.hp - amount);
      if (f.role === 'master' && this.masterMode === 'spar' && f.hp <= 1 && by && by.role === 'player') {
        this.masterMode = 'idle'; f.stunT = 1.2; f.hp = MAX_HP;
        this.fx.push({ t: 'event', x: f.x, y: f.y, z: f.z, k: 'yield', a: by.id, v: f.id, msg: `${MASTER_NAME} yields` });
      }
      return;
    }
    f.hp -= amount;
    if (f.hp <= 0) this.eliminate(f, by ? by.id : f.lastHitBy && this.time - f.lastHitT < 6 ? f.lastHitBy : null, by ? 'ko' : 'zone');
  }

  private eliminate(f: Fighter, byId: string | null, how: string) {
    if (!f.alive || this.phase === 'countdown') return;
    f.alive = false; f.hp = 0; f.state = 'dead'; f.attack = null; f.charging = false; f.braceT = 0;
    const killer = byId ? this.fighters.get(byId) : null;
    if (killer && killer !== f) { killer.kills++; killer.stats.kills++; killer.stats.weaponKills[killer.weapon] = (killer.stats.weaponKills[killer.weapon] ?? 0) + 1; }
    // bots sometimes show off after a takedown
    if (killer && killer !== f && killer.brain && killer.alive && Math.random() < 0.4) { killer.brain.emoteHold = 2.2; killer.attack = null; this.emote(killer, BOT_EMOTES[Math.floor(Math.random() * BOT_EMOTES.length)]); }
    // drop weapon + a health orb for the victor
    if (f.weapon !== 'fists' && f.y > this.map.killY + 2) this.weapons.push({ id: ++this.weaponSeq, w: f.weapon, x: f.x, y: Math.max(f.y, 0) + 0.3, z: f.z, r: f.rarity });
    if (this.mode === 'royale' && f.y > this.map.killY + 2) this.orbs.push({ id: ++this.orbSeq, x: f.x + 0.8, y: Math.max(f.y, 0) + 0.6, z: f.z });
    f.weapon = 'fists'; f.rarity = 0;
    if (this.mode === 'mayhem') {
      const scorer = killer && killer !== f && !this.sameTeam(killer, f) ? killer.team : 1 - f.team;
      if (this.phase === 'live') this.teams[scorer]++;
      const verb2 = how === 'fell' ? 'knocked out' : 'eliminated';
      this.fx.push({ t: 'elim', x: f.x, y: f.y + 1, z: f.z, a: killer?.id, v: f.id, msg: killer && killer !== f ? `${killer.name} ${verb2} ${f.name}` : `${f.name} fell`, k: `team${scorer}` });
      f.respawnT = 3;
      if (this.teams[scorer] >= TEAM_GOAL && this.phase === 'live') this.finish();
      return;
    }
    const secondWind = this.mode === 'royale' && f.lives > 0 && this.liveTime < SECOND_WIND_UNTIL && this.phase === 'live';
    const verb = how === 'fell' ? 'knocked out' : 'eliminated';
    const msg = killer && killer !== f ? `${killer.name} ${verb} ${f.name}` : `${f.name} ${how === 'fell' ? 'fell out of the arena' : 'was caught by the zone'}`;
    this.fx.push({ t: 'elim', x: f.x, y: f.y + 1, z: f.z, a: killer?.id, v: f.id, msg: secondWind ? `${msg} · Second Wind` : msg, k: secondWind ? 'sw' : undefined });
    if (secondWind) { f.lives--; f.respawnT = 5; f.stats.secondWinds++; return; }
    f.placement = this.placeCounter--;
    this.checkEnd();
  }

  private remaining() { let n = 0; for (const x of this.fighters.values()) if (x.alive || x.respawnT > 0) n++; return n; }
  private checkEnd() {
    const n = this.remaining();
    if (n <= 1 && this.phase === 'live') this.finish();
    else if (!this.lastStand && this.phase === 'live' && n <= (this.mode === 'royale' ? 4 : 2) && this.liveTime > 20) {
      this.lastStand = true; this.stage = this.mode === 'royale' ? 'Last Stand' : 'Final Duel';
      this.fx.push({ t: 'event', x: 0, y: 0, z: 0, k: 'laststand', msg: this.stage });
    }
  }

  private respawn(f: Fighter) {
    if (this.mode === 'mayhem' && f.team >= 0) {
      const sp = this.teamSpawns[f.team][Math.floor(Math.random() * this.teamSpawns[f.team].length)];
      Object.assign(f, { alive: true, hp: MAX_HP, x: sp[0], y: sp[1] + 6, z: sp[2], vx: 0, vy: -4, vz: 0, invulnT: 2, stunT: 0, respawnT: 0, state: 'air' as PState, lastDmgT: this.time });
      this.fx.push({ t: 'respawn', x: f.x, y: sp[1], z: f.z, a: f.id });
      return;
    }
    // drop back in somewhere inside the zone, away from everyone
    let best = { x: 0, z: 0 }, bestD = -1;
    for (let i = 0; i < 12; i++) {
      const cx = this.zone?.x ?? 0, cz = this.zone?.z ?? 0, rr = (this.zone?.r ?? 40) * 0.7;
      const a = Math.random() * Math.PI * 2, d = Math.random() * rr;
      const x = Math.max(-this.map.half + 3, Math.min(this.map.half - 3, cx + Math.cos(a) * d)), z = Math.max(-this.map.half + 3, Math.min(this.map.half - 3, cz + Math.sin(a) * d));
      let near = 1e9;
      for (const o of this.fighters.values()) if (o.alive) near = Math.min(near, Math.hypot(o.x - x, o.z - z));
      if (near > bestD) { bestD = near; best = { x, z }; }
    }
    Object.assign(f, { alive: true, hp: MAX_HP, x: best.x, y: 14, z: best.z, vx: 0, vy: -6, vz: 0, invulnT: 2.5, stunT: 0, respawnT: 0, state: 'air' as PState, lastDmgT: this.time });
    this.fx.push({ t: 'respawn', x: f.x, y: 0, z: f.z, a: f.id });
  }

  isActive(id: string) { return this.active.some((e) => e.id === id && e.until > this.liveTime); }

  private runEvents(dt: number) {
    while (this.schedule.length && this.schedule[0].at <= this.liveTime) {
      const e = this.schedule.shift()!;
      if (e.stage) { if (!this.lastStand) this.stage = e.stage; this.fx.push({ t: 'event', x: 0, y: 0, z: 0, k: 'stage', msg: e.stage }); continue; }
      if (e.id === 'supply') this.spawnSupply(e.name.startsWith('Legendary'));
      if (e.id === 'springs') {
        this.areas = [];
        for (let i = 0; i < 3; i++) {
          const cx = this.zone?.x ?? 0, cz = this.zone?.z ?? 0, rr = (this.zone?.r ?? 40) * 0.6, a = Math.random() * Math.PI * 2, d = Math.random() * rr;
          this.areas.push({ kind: 'springs', x: cx + Math.cos(a) * d, z: cz + Math.sin(a) * d, r: 4.5 });
        }
      }
      if (e.dur) this.active.push({ id: e.id, name: e.name, until: this.liveTime + e.dur });
      this.fx.push({ t: 'event', x: 0, y: 0, z: 0, k: e.id, msg: e.name });
    }
    this.active = this.active.filter((a) => a.until > this.liveTime);
    if (!this.isActive('springs')) this.areas = [];
    // falling supply crates
    for (const w of this.weapons) {
      if (!w.fall) continue;
      w.vy = (w.vy ?? -4) - 6 * dt;
      w.y += Math.max(-9, w.vy) * dt;
      const floor = raycast(this.map, w.x, w.y + 0.5, w.z, 0, -1, 0, 60);
      const gy = floor !== null ? w.y + 0.5 - floor : this.map.ground ? 0 : -999;
      if (w.y <= gy + 0.3) { w.y = gy + 0.3; w.fall = false; this.fx.push({ t: 'supply', x: w.x, y: w.y, z: w.z }); }
    }
    void dt;
  }

  private spawnSupply(legendary: boolean) {
    const cx = this.zone?.x ?? 0, cz = this.zone?.z ?? 0, rr = (this.zone?.r ?? 30) * 0.55;
    const a = Math.random() * Math.PI * 2, d = Math.random() * rr;
    const x = Math.max(-this.map.half + 4, Math.min(this.map.half - 4, cx + Math.cos(a) * d)), z = Math.max(-this.map.half + 4, Math.min(this.map.half - 4, cz + Math.sin(a) * d));
    const w = WEAPON_LIST[Math.floor(Math.random() * WEAPON_LIST.length)];
    this.weapons.push({ id: ++this.weaponSeq, w, x, y: 45, z, r: legendary ? 3 : Math.max(2, rollRarity(0.1)), fall: true, vy: -4, sup: true });
    for (let i = 0; i < 2; i++) this.orbs.push({ id: ++this.orbSeq, x: x + (i ? 1.6 : -1.6), y: 0.6, z: z + 1 });
  }

  private finish() {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.timer = 8;
    let winner: Fighter | null = null, teamWin = -1;
    if (this.mode === 'mayhem') {
      teamWin = this.teams[0] >= this.teams[1] ? 0 : 1;
      // winners rank 1..n by eliminations, then the losing team (the podium shows the winning team's top three)
      const ranked = [...this.fighters.values()].sort((a, b) => Number(b.team === teamWin) - Number(a.team === teamWin) || b.kills - a.kills);
      ranked.forEach((f, i) => { f.placement = i + 1; });
      winner = ranked[0] ?? null;
      for (const f of this.fighters.values()) if (f.brain && f.alive && f.team === teamWin && Math.random() < 0.7) { f.brain.emoteHold = 8; f.attack = null; f.stunT = 0; this.emote(f, Math.random() < 0.5 ? 'cheer' : 'dance'); }
    } else {
      for (const f of this.fighters.values()) if (!f.alive && f.respawnT > 0) { f.respawnT = 0; f.placement = this.placeCounter--; }
      const alive = [...this.fighters.values()].filter((x) => x.alive).sort((a, b) => b.hp - a.hp);
      alive.forEach((f) => { f.placement = this.placeCounter--; });
      winner = alive[alive.length - 1] ?? null; // gets placement 1 (last decremented)
    }
    if (teamWin < 0 && winner?.brain) { winner.brain.emoteHold = 8; winner.attack = null; winner.stunT = 0; this.emote(winner, Math.random() < 0.5 ? 'cheer' : 'dance'); }
    const results = new Map<string, MatchResult>();
    const podium = [...this.fighters.values()].filter((x) => x.placement >= 1 && x.placement <= 3).sort((a, b) => a.placement - b.placement)
      .map((x) => ({ id: x.id, name: x.name, cos: x.cos, w: x.alive ? x.weapon : 'fists' as const, bot: x.bot, place: x.placement, kills: x.kills }));
    for (const f of this.fighters.values()) {
      if (f.bot) continue;
      const win = teamWin >= 0 ? f.team === teamWin : f.placement === 1;
      results.set(f.id, {
        winnerId: winner?.id ?? null, winnerName: teamWin >= 0 ? `Team ${TEAM_NAMES[teamWin]} (${this.teams[teamWin]}-${this.teams[1 - teamWin]})` : winner?.name ?? 'Nobody', placement: teamWin >= 0 ? (win ? 1 : 2) : f.placement, total: this.fighters.size, kills: f.kills,
        xp: 0, coins: 0, mode: this.mode, stats: f.stats, podium,
      });
      void win;
    }
    this.onEnd(this, results);
  }

  private tryPickup(f: Fighter) {
    let best: WeaponEnt | null = null, bd = 2.4;
    for (const w of this.weapons) {
      if (w.fall) continue;
      const d = Math.hypot(w.x - f.x, w.z - f.z);
      if (d < bd && Math.abs(w.y - f.y) < 2) { bd = d; best = w; }
    }
    if (!best) return;
    this.weapons = this.weapons.filter((w) => w !== best);
    if (f.weapon !== 'fists' && this.mode !== 'dojo') this.weapons.push({ id: ++this.weaponSeq, w: f.weapon, x: f.x, y: f.y + 0.3, z: f.z, r: f.rarity });
    f.weapon = best.w; f.rarity = best.r; f.comboIdx = 0;
    if (best.sup) f.stats.supply++;
    f.mv = f.bot ? 0 : masteryVariant(masteryLevel(f.mastery[f.weapon] ?? 0));
    this.fx.push({ t: 'pickup', x: f.x, y: f.y, z: f.z, a: f.id, w: best.w, d: best.r, msg: `${['', 'Rare ', 'Epic ', 'Legendary '][best.r]}${WEAPONS[best.w].name}` });
  }

  private useAbility(f: Fighter, slot: 0 | 1, wx: number, wz: number) {
    const id = f.abilities[slot];
    f.cd[slot] = ABILITIES[id].cooldown;
    f.anim = id; f.animT = 0;
    const fx = -Math.sin(f.input.yaw), fz = -Math.cos(f.input.yaw);
    switch (id) {
      case 'shockwave': {
        for (const t of this.fighters.values()) {
          if (t === f || !t.alive) continue;
          const dx = t.x - f.x, dz = t.z - f.z, d = Math.hypot(dx, dz);
          if (d < 6.5 && Math.abs(t.y - f.y) < 3) this.applyHit(f, t, 8, 17 * (1 - d / 10), 6, dx / (d || 1), dz / (d || 1));
        }
        this.fx.push({ t: 'shockwave', x: f.x, y: f.y + 0.5, z: f.z, a: f.id });
        break;
      }
      case 'blink': {
        const moving = Math.hypot(wx, wz) > 0.1;
        const dx = moving ? wx : fx, dz = moving ? wz : fz, l = Math.hypot(dx, dz) || 1;
        const sx = f.x, sy = f.y, sz = f.z;
        let dist = 0;
        for (let d = 0.5; d <= 8; d += 0.5) {
          if (insideSolid(this.map, sx + (dx / l) * d, sy, sz + (dz / l) * d)) break;
          dist = d;
        }
        f.x = sx + (dx / l) * dist; f.z = sz + (dz / l) * dist;
        f.invulnT = 0.2; f.vy = Math.max(f.vy, 0);
        this.fx.push({ t: 'blink', x: sx, y: sy + 1, z: sz, a: f.id, msg: `${f.x.toFixed(2)},${f.y.toFixed(2)},${f.z.toFixed(2)}` });
        break;
      }
      case 'slam': {
        f.slamming = true;
        if (f.grounded) f.vy = 13; else f.vy = -32;
        setTimeout(() => { if (f.alive && f.slamming && !f.grounded) f.vy = -32; }, 350);
        break;
      }
      case 'grapple': {
        const cp = Math.cos(f.input.pitch);
        const dx = fx * cp, dz = fz * cp; // pitch>0 = looking up
        const dyy = Math.sin(f.input.pitch);
        const hit = raycast(this.map, f.x, f.y + 1.5, f.z, dx, dyy, dz, 28);
        if (hit !== null && hit > 2) {
          const px = f.x + dx * hit, py = f.y + 1.5 + dyy * hit, pz = f.z + dz * hit;
          const vx = px - f.x, vy = py - f.y, vz = pz - f.z, l = Math.hypot(vx, vy, vz);
          f.vx = (vx / l) * 24; f.vy = (vy / l) * 24 + 6; f.vz = (vz / l) * 24;
          f.stunT = 0; f.jumps = 1;
          this.fx.push({ t: 'grapple', x: px, y: py, z: pz, a: f.id });
        } else {
          f.cd[slot] = 1; // whiff: short cooldown, counterplay is aiming
        }
        break;
      }
      case 'tornado': {
        f.attack = { def: { windup: 0.1, active: 0.9, recovery: 0.25, range: 2.8, arc: Math.PI, damage: 4, knockback: 6, lift: 3 }, key: 'tornado', t: 0, hit: new Set(), kind: 'ability', idx: 0 };
        this.fx.push({ t: 'tornado', x: f.x, y: f.y, z: f.z, a: f.id });
        break;
      }
      case 'uppercut': {
        f.yaw = f.input.yaw;
        const hitSet = new Set<string>();
        this.hitConeCustom(f, 2.6, 60, (t, dx, dz) => { hitSet.add(t.id); this.applyHit(f, t, 13, 2, 17, dx, dz); });
        f.vy = 10; f.grounded = false;
        this.fx.push({ t: 'uppercut', x: f.x, y: f.y + 1, z: f.z, a: f.id });
        break;
      }
    }
  }

  private hitConeCustom(f: Fighter, range: number, arcDeg: number, cb: (t: Fighter, dx: number, dz: number) => void) {
    const fx = -Math.sin(f.yaw), fz = -Math.cos(f.yaw);
    for (const t of this.fighters.values()) {
      if (t === f || !t.alive) continue;
      const dx = t.x - f.x, dz = t.z - f.z, d = Math.hypot(dx, dz);
      if (d > range + MOVE.radius || Math.abs(t.y - f.y) > 2) continue;
      if (d > 0.6 && Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / d))) > (arcDeg * Math.PI) / 180) continue;
      cb(t, dx / (d || 1), dz / (d || 1));
    }
  }

  private slamImpact(f: Fighter) {
    f.slamming = false;
    for (const t of this.fighters.values()) {
      if (t === f || !t.alive) continue;
      const dx = t.x - f.x, dz = t.z - f.z, d = Math.hypot(dx, dz);
      if (d < 5 && Math.abs(t.y - f.y) < 2.5) this.applyHit(f, t, 18, 11, 9, dx / (d || 1), dz / (d || 1));
    }
    this.fx.push({ t: 'slam', x: f.x, y: f.y, z: f.z, a: f.id });
  }

  private updateZone(dt: number) {
    const z = this.zone;
    if (!z) return;
    z.t += dt;
    const WAIT = ZONE_WAIT[Math.min(z.stage, ZONE_WAIT.length - 1)], SHRINK = ZONE_SHRINK[Math.min(z.stage, ZONE_SHRINK.length - 1)];
    if (z.stage < ZONE_RADII.length - 1) {
      if (z.t > WAIT) {
        const k = Math.min(1, (z.t - WAIT) / SHRINK);
        z.to = ZONE_RADII[z.stage + 1];
        z.r = z.from + (z.to - z.from) * k;
        if (k >= 1) { z.stage++; z.from = z.r; z.t = 0; }
      } else z.to = ZONE_RADII[z.stage + 1];
    }
  }

  zoneShrinkIn() { const z = this.zone; if (!z) return 0; return Math.max(0, ZONE_WAIT[Math.min(z.stage, ZONE_WAIT.length - 1)] - z.t); }

  // ================= Dojo =================
  private setupDojo() {
    this.phase = 'live'; this.timer = 99999;
    const list = [...this.fighters.values()];
    const sp = this.map.spawns;
    const master = list.find((f) => f.bot)!;
    Object.assign(master, { role: 'master', name: MASTER_NAME, cos: { character: 2, hair: 0, primary: '#F3F6F2', accent: '#A8E66A' }, x: sp[1][0], y: sp[1][1], z: sp[1][2], weapon: 'katana', yaw: 0 });
    master.input.yaw = 0;
    let di = 0;
    for (const f of list) {
      if (!f.bot || f === master) continue;
      const p = sp[2 + (di % 3)];
      Object.assign(f, { role: 'dummy', name: 'Training Dummy', brain: null, cos: { character: 1, hair: 1, primary: '#202720', accent: '#F3F6F2' }, x: p[0], y: p[1], z: p[2], yaw: Math.PI / 2 });
      f.input.yaw = Math.PI / 2; di++;
    }
    const human = list.find((f) => !f.bot);
    if (human) Object.assign(human, { x: sp[0][0], y: sp[0][1], z: sp[0][2], yaw: Math.PI });
    // weapon rack: one of every weapon, respawning
    const order = WEAPON_LIST;
    this.weapons = [];
    this.rack = this.map.weaponSpawns.slice(0, order.length).map(([x, y, z], i) => ({ w: order[i], x, y, z, gone: 0 }));
    for (const r of this.rack) this.weapons.push({ id: ++this.weaponSeq, w: r.w, x: r.x, y: r.y, z: r.z, r: 0 });
  }

  private master() { for (const f of this.fighters.values()) if (f.role === 'master') return f; return null; }
  private dojoPlayer() { for (const f of this.fighters.values()) if (f.role === 'player') return f; return null; }

  dojoCommand(f: Fighter, msg: { kind: string; mode?: string; demo?: string; w?: string }) {
    if (this.mode !== 'dojo' || !msg) return;
    const m = this.master();
    if (msg.kind === 'master' && m) {
      if (msg.mode === 'demo' && msg.demo && msg.demo in DEMOS) this.startDemo(msg.demo as DemoId);
      else if (msg.mode === 'idle' || msg.mode === 'attack' || msg.mode === 'spar') { this.masterMode = msg.mode; this.demo = null; if (msg.mode !== 'spar') m.weapon = msg.mode === 'attack' ? 'katana' : m.weapon; m.hp = MAX_HP; }
    } else if (msg.kind === 'dummies' && (msg.mode === 'idle' || msg.mode === 'block')) this.dummyMode = msg.mode;
    else if (msg.kind === 'equip' && typeof msg.w === 'string' && msg.w in WEAPONS) { f.weapon = msg.w as WeaponId; f.rarity = 0; f.comboIdx = 0; f.mv = masteryVariant(masteryLevel(f.mastery[f.weapon] ?? 0)); this.fx.push({ t: 'pickup', x: f.x, y: f.y, z: f.z, a: f.id, w: f.weapon, d: 0, msg: WEAPONS[f.weapon].name }); }
    else if (msg.kind === 'reset') {
      const sp = this.map.spawns;
      for (const x of this.fighters.values()) { x.hp = MAX_HP; x.stunT = 0; x.attack = null; x.charging = false; x.vx = x.vy = x.vz = 0; }
      Object.assign(f, { x: sp[0][0], y: sp[0][1], z: sp[0][2] });
      this.setupDummies();
    }
  }

  private setupDummies() {
    const sp = this.map.spawns; let i = 0;
    for (const d of this.fighters.values()) if (d.role === 'dummy') { const p = sp[2 + (i++ % 3)]; Object.assign(d, { x: p[0], y: p[1], z: p[2], vx: 0, vz: 0 }); }
  }

  private startDemo(id: DemoId) {
    const m = this.master();
    const target = [...this.fighters.values()].find((f) => f.role === 'dummy');
    if (!m || !target) return;
    const d = DEMOS[id];
    this.setupDummies();
    target.hp = MAX_HP;
    // clear stage: target in the open, the spare dummies parked behind it (out of the camera line)
    Object.assign(target, { x: 12, y: 0.3, z: 2, vx: 0, vz: 0 });
    let k = 0;
    for (const o of this.fighters.values()) if (o.role === 'dummy' && o !== target) { Object.assign(o, { x: 17, y: 0.3, z: k++ ? 5 : -1, vx: 0, vz: 0 }); }
    const dist = d.start === 'far' ? 7.5 : 2.2;
    // stand to the dummy's west, facing it
    Object.assign(m, { x: target.x - dist, y: target.y, z: target.z, vx: 0, vy: 0, vz: 0, attack: null, charging: false, stunT: 0, weapon: d.weapon, rarity: 0, comboIdx: 0, comboT: 0 });
    this.masterMode = 'demo';
    this.demo = { id, t: 0, target: target.id };
    this.fx.push({ t: 'event', x: m.x, y: m.y, z: m.z, k: 'demo', a: m.id, v: target.id, msg: id });
  }

  private dojoTick(dt: number) {
    // rack respawn
    for (const r of this.rack) {
      const present = this.weapons.some((w) => w.w === r.w && Math.abs(w.x - r.x) < 0.3 && Math.abs(w.z - r.z) < 0.3);
      if (present) { r.gone = 0; continue; }
      r.gone += dt;
      if (r.gone > 2.5) { this.weapons.push({ id: ++this.weaponSeq, w: r.w, x: r.x, y: r.y, z: r.z, r: 0 }); r.gone = 0; }
    }
    const yawTo = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.atan2(-(b.x - a.x), -(b.z - a.z));
    const player = this.dojoPlayer();
    // dummies: stand still, optionally guarding toward the player
    for (const d of this.fighters.values()) {
      if (d.role !== 'dummy') continue;
      const inp = d.input;
      inp.mx = 0; inp.mz = 0; inp.sprint = false; inp.hh = false;
      inp.block = this.dummyMode === 'block' && !!player;
      if (player) inp.yaw = yawTo(d, player);
    }
    const m = this.master();
    if (!m || !player) return;
    const inp = m.input;
    if (this.masterMode === 'spar') return; // botThink drives him
    inp.mx = 0; inp.mz = 0; inp.sprint = false; inp.block = false; inp.hh = false; inp.jh = false;
    if (this.masterMode === 'demo' && this.demo) {
      const dm = DEMOS[this.demo.id];
      const target = this.fighters.get(this.demo.target);
      const t0 = this.demo.t; this.demo.t += dt; const t1 = this.demo.t;
      if (target) inp.yaw = yawTo(m, target);
      for (const st of dm.steps) {
        const dur = st.dur ?? 0;
        const firesNow = st.at >= t0 && st.at < t1;
        const holding = dur > 0 && t1 >= st.at && t1 < st.at + dur;
        if (!firesNow && !holding) continue;
        for (const [k, v] of Object.entries(st.inp)) {
          const edge = k === 'light' || k === 'heavy' || k === 'jump' || k === 'dash' || k === 'slide';
          if (edge) { if (firesNow) (inp as unknown as Record<string, unknown>)[k] = v; }
          else (inp as unknown as Record<string, unknown>)[k] = v;
        }
      }
      if (this.demo.t > dm.length) { this.fx.push({ t: 'event', x: m.x, y: m.y, z: m.z, k: 'demoEnd', a: m.id, msg: this.demo.id }); this.demo = null; this.masterMode = 'idle'; m.weapon = 'katana'; this.setupDummies(); }
      return;
    }
    if (this.masterMode === 'attack') {
      // approach, then a slow, readable heavy swing every 1.8 s
      inp.yaw = yawTo(m, player);
      const d = Math.hypot(player.x - m.x, player.z - m.z);
      if (d > 2.2) inp.mz = 1;
      this.masterAtkT -= dt;
      if (d < 3 && this.masterAtkT <= 0 && !m.attack && m.stunT <= 0) { inp.heavy = true; inp.hh = false; this.masterAtkT = 1.8; }
      return;
    }
    // idle: return to the dais and watch the student
    const home = this.map.spawns[1];
    const dh = Math.hypot(home[0] - m.x, home[2] - m.z);
    if (dh > 0.8) { inp.yaw = yawTo(m, { x: home[0], z: home[2] }); inp.mz = 1; }
    else inp.yaw = yawTo(m, player);
  }

  private snapOf(f: Fighter): PlayerSnap {
    return {
      id: f.id, n: f.name, bot: f.bot, x: r2(f.x), y: r2(f.y), z: r2(f.z), vx: r2(f.vx), vy: r2(f.vy), vz: r2(f.vz), yaw: r2(f.yaw), hp: Math.ceil(Math.max(0, f.hp)), w: f.weapon, r: f.rarity, mv: f.mv,
      st: f.alive ? f.state : 'dead', an: f.anim, at: r2(f.animT), k: f.kills, cos: f.cos, cd1: r2(f.cd[0]), cd2: r2(f.cd[1]), ab: f.abilities,
      ch: f.charging ? r2(Math.min(1, f.charge / SMASH_FULL)) : 0, ct: r2(f.counterT), rs: f.alive ? 0 : Math.ceil(f.respawnT), lv: f.lives, ti: f.title, rk: f.rank, ro: f.role, tm: f.team >= 0 ? f.team : undefined, em: f.emote ?? undefined, et: f.emote ? r2(f.emoteT) : undefined,
    };
  }

  private broadcast() {
    const players = [...this.fighters.values()].map((f) => this.snapOf(f));
    const events: ActiveEvent[] = this.active.map((e) => ({ id: e.id, name: e.name, left: Math.ceil(e.until - this.liveTime) }));
    if (this.lastStand) events.unshift({ id: 'laststand', name: this.stage, left: 0 });
    const base: Omit<Snapshot, 'ack'> = {
      t: Math.round(this.time * 1000) / 1000, phase: this.phase, stage: this.stage, timer: Math.max(0, Math.ceil(this.timer)), alive: this.remaining(), players,
      weapons: this.weapons.map(({ id, w, x, y, z, r, fall }) => ({ id, w, x: r2(x), y: r2(y), z: r2(z), r, fall })),
      orbs: this.orbs, areas: this.areas, events,
      teams: this.mode === 'mayhem' ? this.teams : undefined,
      pr: this.shots.length ? this.shots.map((p) => ({ id: p.id, x: r2(p.x), y: r2(p.y), z: r2(p.z), vx: r2(p.vx), vz: r2(p.vz), k: p.k, o: p.owner })) : undefined,
      zone: this.zone ? { x: r2(this.zone.x), z: r2(this.zone.z), r: r2(this.zone.r), next: this.zone.to, shrinkIn: Math.ceil(this.zoneShrinkIn()) } : null,
      fx: this.fx,
    };
    // names/outfits/abilities rarely change: send them in a full snapshot once a second (and to new
    // sockets right away); the snapshots in between are much smaller
    this.snapSeq++;
    let lite: PlayerSnap[] | null = null;
    for (const f of this.fighters.values()) {
      if (f.bot || !f.socketId || !f.connected) continue;
      const lastFull = this.fullSent.get(f.socketId);
      const full = lastFull === undefined || this.snapSeq - lastFull >= 30;
      if (full) { this.fullSent.set(f.socketId, this.snapSeq); this.io.to(f.socketId).emit('snap', { ...base, ack: f.ack }); continue; }
      lite ??= players.map((p) => { const q = { ...p } as Partial<PlayerSnap>; for (const k of STATIC_KEYS) delete q[k]; return q as PlayerSnap; });
      this.io.to(f.socketId).emit('snap', { ...base, players: lite, ack: f.ack });
    }
  }
}

const STATIC_KEYS = ['n', 'bot', 'cos', 'ab', 'ti', 'rk', 'ro', 'tm'] as const;
function r2(n: number) { return Math.round(n * 100) / 100; }
function lerpAngle(a: number, b: number, t: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
