// Shared game data used by both server (authoritative) and client (visuals / HUD).

export const TICK_RATE = 30; // snapshot broadcast rate
export const SIM_RATE = 60; // authoritative simulation rate
export const MAX_PLAYERS = 16;
export const MIN_HUMANS_TO_START = 1;
export const LOBBY_FILL_SECONDS = 8; // wait for humans before filling with bots

export const COLORS = {
  green: '#A8E66A',
  white: '#FFFFFF',
  dark: '#202720',
  off: '#F3F6F2',
};

export type WeaponId =
  | 'fists' | 'katana' | 'dual' | 'hammer' | 'staff' | 'axe'
  | 'greatsword' | 'spear' | 'scythe' | 'gauntlets' | 'rapier' | 'mace' | 'odachi' | 'fans' | 'kusarigama' | 'tonfa'
  | 'raylaser' | 'plasma' | 'raillance';

export interface AttackDef {
  windup: number; // seconds before hitbox is active
  active: number; // seconds hitbox is active
  recovery: number; // seconds after active before next action
  range: number; // reach from body center (m)
  arc: number; // half-angle of the swing cone (radians)
  damage: number;
  knockback: number; // negative = pull toward attacker
  lift: number; // vertical knockback
}

/** Charged "Huss-Smash": every weapon's hold-heavy special. */
export type SmashKind = 'burst' | 'iaido' | 'cyclone' | 'quake' | 'nova' | 'cleave' | 'pierce' | 'vortex' | 'rising' | 'flurry' | 'gust' | 'chain' | 'counter' | 'overload' | 'crescent' | 'railgun';
export interface SmashDef { kind: SmashKind; name: string; desc: string; range: number; damage: number; knockback: number; lift: number; hits?: number; dash?: number }

export type WeaponClass = 'Fast' | 'Balanced' | 'Heavy' | 'Reach' | 'Technical';
export interface WeaponDef {
  id: WeaponId;
  name: string;
  cls: WeaponClass;
  desc: string;
  strengths: string;
  weakness: string;
  color: string;
  moveMul: number;
  grip: 'none' | '1h' | '2h' | 'dual';
  light: AttackDef[]; // combo chain
  heavy: AttackDef;
  air: AttackDef;
  smash: SmashDef;
  comboWindow: number;
  stunMul?: number; // hit-stun multiplier
  blockMul?: number; // damage taken while blocking (lower is better)
  stats: { speed: number; power: number; reach: number; control: number }; // 1-5, for the Armory
  /** Energy weapons: what light/air and heavy attacks fire (bolt = projectile, wave = piercing crescent, beam/rail = instant line). */
  shot?: { light?: 'bolt'; heavy?: 'beam' | 'wave' | 'rail' };
}

const a = (windup: number, active: number, recovery: number, range: number, arcDeg: number, damage: number, knockback: number, lift = 1): AttackDef => ({
  windup, active, recovery, range, arc: (arcDeg * Math.PI) / 180, damage, knockback, lift,
});
const sm = (kind: SmashKind, name: string, desc: string, range: number, damage: number, knockback: number, lift: number, extra: Partial<SmashDef> = {}): SmashDef => ({ kind, name, desc, range, damage, knockback, lift, ...extra });

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  fists: {
    id: 'fists', name: 'Fists', cls: 'Fast', grip: 'none', color: '#F3F6F2', moveMul: 1.05, comboWindow: 0.45,
    desc: 'Your starting tools. Quick jabs that flow into launchers.', strengths: 'Fast, mobile', weakness: 'Short reach, low damage',
    light: [a(0.06, 0.08, 0.14, 1.7, 55, 6, 3), a(0.06, 0.08, 0.14, 1.7, 55, 6, 3), a(0.1, 0.1, 0.3, 1.9, 60, 10, 7, 3)],
    heavy: a(0.3, 0.12, 0.45, 2.0, 50, 16, 11, 4), air: a(0.08, 0.12, 0.2, 1.8, 70, 8, 5, -6),
    smash: sm('burst', 'Huss Burst', 'Point-blank uppercut that launches everything in front of you.', 2.6, 24, 6, 15),
    stats: { speed: 5, power: 1, reach: 1, control: 3 },
  },
  katana: {
    id: 'katana', name: 'Katana', cls: 'Fast', grip: '1h', color: '#A8E66A', moveMul: 1.08, comboWindow: 0.5,
    desc: 'Flowing four-hit chains and a lightning draw-cut.', strengths: 'Combos, mobility', weakness: 'Weak into blocks',
    light: [a(0.07, 0.08, 0.12, 2.4, 70, 9, 3), a(0.07, 0.08, 0.12, 2.4, 70, 9, 3), a(0.07, 0.08, 0.14, 2.4, 80, 9, 4), a(0.12, 0.1, 0.35, 2.8, 90, 14, 8, 3)],
    heavy: a(0.32, 0.12, 0.45, 3.4, 30, 24, 10, 2), air: a(0.08, 0.12, 0.2, 2.4, 90, 11, 5, -7),
    smash: sm('iaido', 'Iaido Flash', 'Blink 7 m forward, cutting through everyone on the line.', 2.2, 32, 9, 4, { dash: 7 }),
    stats: { speed: 5, power: 3, reach: 3, control: 3 },
  },
  dual: {
    id: 'dual', name: 'Dual Blades', cls: 'Fast', grip: 'dual', color: '#7FD1C1', moveMul: 1.1, comboWindow: 0.4,
    desc: 'Five-hit flurries. Shreds anyone caught off guard.', strengths: 'Highest hit rate', weakness: 'Low damage per hit',
    light: [a(0.04, 0.06, 0.08, 1.9, 75, 5, 2), a(0.04, 0.06, 0.08, 1.9, 75, 5, 2), a(0.04, 0.06, 0.08, 1.9, 75, 5, 2), a(0.04, 0.06, 0.08, 1.9, 75, 5, 2), a(0.08, 0.1, 0.3, 2.1, 180, 10, 7, 3)],
    heavy: a(0.25, 0.25, 0.4, 2.3, 180, 18, 9, 5), air: a(0.06, 0.15, 0.2, 2.0, 120, 8, 4, -7),
    smash: sm('cyclone', 'Blade Storm', 'Spin into a six-hit storm that drags enemies along.', 3.0, 7, 3, 2, { hits: 6 }),
    stats: { speed: 5, power: 2, reach: 2, control: 4 },
  },
  hammer: {
    id: 'hammer', name: 'War Hammer', cls: 'Heavy', grip: '2h', color: '#C9A15B', moveMul: 0.9, comboWindow: 0.6,
    desc: 'Every swing is an event. Crushes guards and sends people flying.', strengths: 'Huge knockback, guard-breaking', weakness: 'Slow, punishable',
    light: [a(0.2, 0.12, 0.3, 2.6, 70, 16, 9, 2), a(0.24, 0.12, 0.45, 2.7, 70, 22, 13, 4)],
    heavy: a(0.55, 0.15, 0.6, 3.2, 180, 34, 18, 7), air: a(0.15, 0.15, 0.35, 2.8, 180, 20, 12, -10),
    smash: sm('quake', 'Earthsplitter', 'Crater the ground: a 7 m shockwave that launches everyone.', 7, 40, 16, 12),
    stats: { speed: 1, power: 5, reach: 3, control: 2 },
  },
  staff: {
    id: 'staff', name: 'Energy Staff', cls: 'Reach', grip: '2h', color: '#9FD8FF', moveMul: 1.0, comboWindow: 0.5,
    desc: 'Long pokes and a green energy nova that clears space.', strengths: 'Reach, crowd control', weakness: 'Weak up close',
    light: [a(0.1, 0.1, 0.16, 3.3, 40, 8, 4), a(0.1, 0.1, 0.16, 3.3, 40, 8, 4), a(0.14, 0.12, 0.32, 3.6, 60, 13, 8, 3)],
    heavy: a(0.4, 0.15, 0.45, 6.0, 12, 20, 12, 3), air: a(0.1, 0.12, 0.22, 3.2, 70, 10, 5, -6),
    smash: sm('nova', 'Verdant Nova', 'Detonate stored energy: a 6 m ring that blasts enemies away.', 6, 28, 20, 6),
    stats: { speed: 3, power: 3, reach: 5, control: 4 },
  },
  axe: {
    id: 'axe', name: 'Battle Axe', cls: 'Balanced', grip: '2h', color: '#E6896A', moveMul: 0.97, comboWindow: 0.5,
    desc: 'Honest, brutal, reliable. Wide cleaves that punish crowds.', strengths: 'Wide arcs, solid damage', weakness: 'Average speed',
    light: [a(0.12, 0.1, 0.2, 2.5, 80, 12, 5), a(0.12, 0.1, 0.2, 2.5, 80, 12, 5), a(0.16, 0.12, 0.38, 2.6, 100, 18, 10, 3)],
    heavy: a(0.4, 0.15, 0.5, 2.8, 120, 26, 13, 6), air: a(0.1, 0.12, 0.25, 2.5, 100, 14, 7, -8),
    smash: sm('cleave', 'Executioner', 'A 220° cleave that hits twice as hard on staggered foes.', 3.8, 38, 14, 5),
    stats: { speed: 3, power: 4, reach: 3, control: 2 },
  },
  greatsword: {
    id: 'greatsword', name: 'Huss Greatsword', cls: 'Heavy', grip: '2h', color: '#F3F6F2', moveMul: 0.92, comboWindow: 0.55,
    desc: 'Massive sweeping arcs with armor-like momentum.', strengths: 'Reach + power', weakness: 'Long recovery',
    light: [a(0.18, 0.12, 0.26, 3.1, 110, 14, 7, 2), a(0.18, 0.12, 0.26, 3.1, 110, 14, 7, 2), a(0.24, 0.14, 0.45, 3.3, 140, 22, 12, 4)],
    heavy: a(0.48, 0.16, 0.55, 3.6, 70, 32, 15, 5), air: a(0.14, 0.14, 0.3, 3.0, 120, 16, 8, -9),
    smash: sm('cyclone', 'Whirlwind', 'Three huge spinning cuts that carry you forward.', 3.9, 14, 10, 4, { hits: 3 }),
    stats: { speed: 2, power: 5, reach: 4, control: 2 },
  },
  spear: {
    id: 'spear', name: 'Wind Spear', cls: 'Reach', grip: '2h', color: '#A8E66A', moveMul: 1.02, comboWindow: 0.5,
    desc: 'Fast thrusts from outside everyone else’s range.', strengths: 'Longest pokes, spacing', weakness: 'Narrow hitbox',
    light: [a(0.08, 0.08, 0.14, 3.8, 22, 9, 5), a(0.08, 0.08, 0.14, 3.8, 22, 9, 5), a(0.12, 0.1, 0.3, 4.2, 30, 14, 9, 2)],
    heavy: a(0.34, 0.12, 0.42, 4.6, 18, 24, 14, 3), air: a(0.1, 0.12, 0.2, 3.4, 40, 11, 6, -8),
    smash: sm('pierce', 'Skewer Dash', 'Rocket 9 m forward, carrying the first enemy on the tip.', 2.4, 30, 18, 3, { dash: 9 }),
    stats: { speed: 4, power: 3, reach: 5, control: 3 },
  },
  scythe: {
    id: 'scythe', name: 'Reaper Scythe', cls: 'Technical', grip: '2h', color: '#202720', moveMul: 1.0, comboWindow: 0.5,
    desc: 'Hooks enemies toward you instead of away — keep them in your combo.', strengths: 'Pulls, combo control', weakness: 'Hard to land at max range',
    light: [a(0.12, 0.1, 0.18, 3.0, 120, 10, -3, 1), a(0.12, 0.1, 0.18, 3.0, 120, 10, -3, 1), a(0.16, 0.12, 0.36, 3.2, 160, 16, 8, 4)],
    heavy: a(0.42, 0.15, 0.48, 3.5, 150, 24, -8, 2), air: a(0.12, 0.12, 0.25, 3.0, 140, 12, -4, -6),
    smash: sm('vortex', 'Soul Harvest', 'Rip everyone within 7 m into a reaping spin.', 7, 30, 10, 6),
    stats: { speed: 3, power: 3, reach: 4, control: 5 },
  },
  gauntlets: {
    id: 'gauntlets', name: 'Thunder Gauntlets', cls: 'Fast', grip: 'none', color: '#A8E66A', moveMul: 1.08, comboWindow: 0.42,
    desc: 'Brawler kit: launchers, juggles and air combos.', strengths: 'Juggles, air game', weakness: 'Short reach',
    light: [a(0.05, 0.08, 0.1, 1.9, 60, 7, 2), a(0.05, 0.08, 0.1, 1.9, 60, 7, 2), a(0.06, 0.08, 0.12, 1.9, 60, 7, 2), a(0.1, 0.1, 0.3, 2.1, 70, 12, 3, 11)],
    heavy: a(0.26, 0.12, 0.4, 2.2, 60, 20, 6, 13), air: a(0.06, 0.1, 0.16, 2.0, 80, 9, 3, 4),
    smash: sm('rising', 'Thunder Rising', 'Rocket upward with everyone in front of you for an air combo.', 2.8, 22, 4, 17),
    stats: { speed: 5, power: 2, reach: 1, control: 5 },
  },
  rapier: {
    id: 'rapier', name: 'Rapier', cls: 'Technical', grip: '1h', color: '#FFFFFF', moveMul: 1.1, comboWindow: 0.45,
    desc: 'Precise thrusts. Parries with a rapier counter for triple damage.', strengths: 'Counters, precision', weakness: 'Narrow, light hits',
    light: [a(0.06, 0.07, 0.12, 2.9, 18, 8, 3), a(0.06, 0.07, 0.12, 2.9, 18, 8, 3), a(0.06, 0.07, 0.12, 3.1, 18, 8, 3), a(0.1, 0.08, 0.3, 3.3, 22, 13, 7, 2)],
    heavy: a(0.3, 0.1, 0.4, 3.8, 14, 26, 10, 2), air: a(0.08, 0.1, 0.18, 2.8, 40, 10, 4, -7),
    smash: sm('flurry', 'Hundred Points', 'Six lightning thrusts in a narrow line.', 3.4, 7, 4, 1, { hits: 6 }),
    stats: { speed: 5, power: 2, reach: 4, control: 4 },
  },
  mace: {
    id: 'mace', name: 'Spiked Mace', cls: 'Balanced', grip: '1h', color: '#C9D2C4', moveMul: 0.98, comboWindow: 0.5,
    desc: 'Every hit staggers longer. Lock people down.', strengths: 'Long stuns', weakness: 'Medium reach',
    light: [a(0.12, 0.1, 0.2, 2.3, 75, 11, 4), a(0.12, 0.1, 0.2, 2.3, 75, 11, 4), a(0.16, 0.12, 0.36, 2.4, 90, 17, 9, 3)],
    heavy: a(0.38, 0.14, 0.48, 2.6, 80, 27, 12, 5), air: a(0.1, 0.12, 0.24, 2.3, 90, 13, 6, -8),
    smash: sm('quake', 'Bell Ringer', 'Slam a 5 m tremor that stuns everyone it touches.', 5, 30, 9, 8),
    stunMul: 1.45,
    stats: { speed: 3, power: 4, reach: 2, control: 4 },
  },
  odachi: {
    id: 'odachi', name: 'Odachi', cls: 'Reach', grip: '2h', color: '#F3F6F2', moveMul: 1.0, comboWindow: 0.55,
    desc: 'A katana the length of a spear. Slow draws, enormous cuts.', strengths: 'Reach, burst', weakness: 'Slow start-up',
    light: [a(0.14, 0.1, 0.2, 3.4, 90, 12, 5, 1), a(0.14, 0.1, 0.2, 3.4, 90, 12, 5, 1), a(0.2, 0.12, 0.4, 3.6, 120, 19, 10, 3)],
    heavy: a(0.46, 0.12, 0.5, 4.2, 40, 30, 12, 2), air: a(0.12, 0.12, 0.26, 3.2, 110, 14, 6, -8),
    smash: sm('iaido', 'Moon Cutter', 'A 10 m draw-cut that leaves a crescent of light.', 2.6, 36, 11, 5, { dash: 10 }),
    stats: { speed: 2, power: 4, reach: 5, control: 3 },
  },
  fans: {
    id: 'fans', name: 'Twin Fans', cls: 'Technical', grip: 'dual', color: '#A8E66A', moveMul: 1.12, comboWindow: 0.45,
    desc: 'Wind dancer. Huge pushes for ring-outs and spacing.', strengths: 'Knockback, mobility', weakness: 'Low damage',
    light: [a(0.07, 0.1, 0.14, 2.6, 100, 6, 7, 2), a(0.07, 0.1, 0.14, 2.6, 100, 6, 7, 2), a(0.1, 0.12, 0.3, 3.0, 140, 10, 14, 5)],
    heavy: a(0.32, 0.16, 0.42, 3.6, 120, 14, 20, 7), air: a(0.08, 0.12, 0.2, 2.6, 120, 8, 9, 2),
    smash: sm('gust', 'Gale Fan', 'A 9 m cone of wind that throws enemies across the arena.', 9, 16, 28, 8),
    stats: { speed: 4, power: 1, reach: 4, control: 5 },
  },
  kusarigama: {
    id: 'kusarigama', name: 'Chain Sickle', cls: 'Technical', grip: '1h', color: '#202720', moveMul: 1.04, comboWindow: 0.5,
    desc: 'Mid-range chain whips and a hook that drags targets in.', strengths: 'Mid range, pulls', weakness: 'Weak point-blank',
    light: [a(0.1, 0.1, 0.16, 3.6, 40, 8, 3), a(0.1, 0.1, 0.16, 3.6, 40, 8, 3), a(0.14, 0.12, 0.32, 4.0, 60, 12, -6, 2)],
    heavy: a(0.36, 0.14, 0.44, 4.4, 50, 18, -10, 2), air: a(0.1, 0.12, 0.22, 3.4, 90, 10, 4, -6),
    smash: sm('chain', 'Hook Shot', 'Hurl the chain 8 m and yank the first enemy into a stun.', 8, 18, -16, 3),
    stats: { speed: 4, power: 2, reach: 4, control: 5 },
  },
  tonfa: {
    id: 'tonfa', name: 'Iron Tonfa', cls: 'Balanced', grip: 'dual', color: '#202720', moveMul: 1.04, comboWindow: 0.45,
    desc: 'Defensive striker. Blocks almost everything and counters hard.', strengths: 'Best guard, counters', weakness: 'Short reach',
    light: [a(0.06, 0.08, 0.12, 2.0, 70, 8, 3), a(0.06, 0.08, 0.12, 2.0, 70, 8, 3), a(0.1, 0.1, 0.3, 2.2, 80, 13, 8, 3)],
    heavy: a(0.3, 0.12, 0.42, 2.3, 70, 21, 12, 5), air: a(0.08, 0.12, 0.2, 2.0, 80, 9, 5, -7),
    smash: sm('counter', 'Iron Wall', 'Brace for 0.6 s; any hit is reflected with a crushing counter.', 2.6, 34, 16, 7),
    blockMul: 0.08,
    stats: { speed: 4, power: 3, reach: 1, control: 4 },
  },
  raylaser: {
    id: 'raylaser', name: 'Ray Laser', cls: 'Reach', grip: '1h', color: '#A8E66A', moveMul: 1.02, comboWindow: 0.45,
    desc: 'Fires fast laser bolts; heavy charges a piercing beam. Parry a bolt to send it back.', strengths: 'Long range, pokes', weakness: 'Bolts can be parried back',
    light: [a(0.1, 0.05, 0.16, 13, 10, 6, 3), a(0.1, 0.05, 0.16, 13, 10, 6, 3), a(0.12, 0.05, 0.3, 13, 10, 8, 5, 2)],
    heavy: a(0.38, 0.05, 0.45, 30, 6, 18, 9, 3), air: a(0.08, 0.05, 0.2, 13, 10, 6, 3, -2),
    smash: sm('overload', 'Overload Beam', 'A 1-second beam that sweeps with your aim and shreds everything it touches.', 26, 6, 4, 2, { hits: 8 }),
    blockMul: 0.5, shot: { light: 'bolt', heavy: 'beam' },
    stats: { speed: 3, power: 2, reach: 5, control: 3 },
  },
  plasma: {
    id: 'plasma', name: 'Plasma Blade', cls: 'Fast', grip: '1h', color: '#A8E66A', moveMul: 1.06, comboWindow: 0.5,
    desc: 'A blade of pure light. Heavy swings throw a crescent wave that cuts through everyone.', strengths: 'Fast combos, ranged heavy', weakness: 'Light hits are weaker',
    light: [a(0.06, 0.08, 0.12, 2.5, 75, 8, 3), a(0.06, 0.08, 0.12, 2.5, 75, 8, 3), a(0.07, 0.08, 0.14, 2.5, 85, 8, 4), a(0.11, 0.1, 0.34, 2.9, 95, 13, 8, 3)],
    heavy: a(0.26, 0.12, 0.42, 2.8, 60, 16, 8, 3), air: a(0.07, 0.12, 0.2, 2.5, 90, 10, 5, -7),
    smash: sm('crescent', 'Crescent Storm', 'Three plasma waves in a fan, piercing every fighter they touch.', 18, 22, 10, 4),
    shot: { heavy: 'wave' },
    stats: { speed: 5, power: 2, reach: 3, control: 4 },
  },
  raillance: {
    id: 'raillance', name: 'Rail Lance', cls: 'Reach', grip: '2h', color: '#F3F6F2', moveMul: 0.98, comboWindow: 0.5,
    desc: 'A long lance with a railgun core. Pokes up close; heavy fires a rail shot across the map.', strengths: 'Snipes, huge knockback', weakness: 'Slow heavy, easy to dodge',
    light: [a(0.1, 0.1, 0.18, 3.4, 25, 9, 4), a(0.1, 0.1, 0.18, 3.4, 25, 9, 4), a(0.14, 0.12, 0.34, 3.8, 30, 13, 9, 2)],
    heavy: a(0.55, 0.05, 0.5, 34, 4, 24, 15, 5), air: a(0.1, 0.12, 0.24, 3.2, 40, 10, 4, -6),
    smash: sm('railgun', 'Railgun', 'Charge, then a 45 m rail shot pierces every fighter in line.', 45, 40, 20, 7),
    shot: { heavy: 'rail' },
    stats: { speed: 2, power: 5, reach: 5, control: 2 },
  },
};

export const WEAPON_LIST = Object.keys(WEAPONS).filter((w) => w !== 'fists') as WeaponId[];

/** Loot rarity: small, visible power steps so loot matters without making progression pay-to-win. */
export const RARITIES = [
  { name: 'Common', mul: 1.0, charge: 1.0 },
  { name: 'Rare', mul: 1.06, charge: 0.95 },
  { name: 'Epic', mul: 1.12, charge: 0.9 },
  { name: 'Legendary', mul: 1.2, charge: 0.8 },
] as const;

/** Mastery variants (cosmetic): unlocked by weapon mastery level. */
export const MASTERY_VARIANTS = ['Standard', 'Verdant', 'Radiant', 'Huss'] as const;

export type AbilityId = 'shockwave' | 'blink' | 'slam' | 'grapple' | 'tornado' | 'uppercut';

export interface AbilityDef { id: AbilityId; name: string; cooldown: number; desc: string; level: number }

export const ABILITIES: Record<AbilityId, AbilityDef> = {
  shockwave: { level: 1, id: 'shockwave', name: 'Shockwave', cooldown: 9, desc: 'Pushes nearby fighters away' },
  blink: { level: 1, id: 'blink', name: 'Blink', cooldown: 6, desc: 'Short directional teleport-dash' },
  slam: { level: 2, id: 'slam', name: 'Ground Slam', cooldown: 10, desc: 'Leap and crash down' },
  grapple: { level: 5, id: 'grapple', name: 'Grapple', cooldown: 8, desc: 'Pull yourself toward where you look' },
  tornado: { level: 7, id: 'tornado', name: 'Tornado', cooldown: 12, desc: 'Spinning multi-hit attack' },
  uppercut: { level: 3, id: 'uppercut', name: 'Uppercut', cooldown: 7, desc: 'Launch an opponent skyward' },
};

export type ModeId = 'royale' | 'knockout' | 'dojo' | 'mayhem';
export const MODES: Record<ModeId, { name: string; desc: string; map: MapId }> = {
  royale: { name: 'Huss Huss Royale', desc: 'Up to 16 fighters. Shrinking zone. Last one standing wins.', map: 'valley' },
  knockout: { name: 'Knockout', desc: 'Small floating arena. Knock everyone off the edge.', map: 'sky' },
  dojo: { name: 'Dojo', desc: 'Train with Master Midori: tutorial, combos and free practice.', map: 'dojo' },
  mayhem: { name: 'Team Mayhem', desc: '4v4 on the sky arena. Respawns on. First team to 20 knockouts wins.', map: 'sky' },
};
export const TEAM_GOAL = 20;
export const TEAM_NAMES = ['Green', 'Snow'] as const;

export type MapId = 'valley' | 'sky' | 'dojo';

export const MOVE = {
  walk: 6.5,
  sprint: 10,
  accelGround: 60,
  accelAir: 18,
  friction: 12,
  gravity: 30,
  jump: 11,
  doubleJump: 10,
  dashSpeed: 22,
  dashTime: 0.16,
  dashCooldown: 0.9,
  slideSpeed: 15,
  slideTime: 0.45,
  wallJumpUp: 10.5,
  wallJumpOut: 9,
  radius: 0.45,
  height: 1.8,
};

export const MAX_HP = 100;
export const SMASH_MIN = 0.4; // seconds of charge before a heavy becomes a Huss-Smash
export const SMASH_FULL = 1.15; // full charge
export const PARRY_WINDOW = 0.2; // block pressed this close to impact = parry
export const ROYALE_TIME = 900;
export const BLOCK_DAMAGE_MUL = 0.25;
export const BLOCK_KNOCK_MUL = 0.3;
