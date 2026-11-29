// Progression: XP/levels, competitive rank, season track, weapon mastery, achievements, titles, daily/weekly challenges.
// Everything here is cosmetic or bragging rights — power comes only from loot found in the match, so new players are never out-statted.
import { WEAPONS, type WeaponId } from './constants';
import type { ChallengeState, MatchStats, Profile, ProgressSummary } from './types';
import { SHOP, FREE_ITEMS } from './shop';

// ---------- levels ----------
export const xpForLevel = (lv: number) => 300 + 60 * (lv - 1); // xp needed to go from lv to lv+1
export function levelInfo(xp: number) {
  let lv = 1, rest = xp;
  while (rest >= xpForLevel(lv) && lv < 200) { rest -= xpForLevel(lv); lv++; }
  return { level: lv, into: rest, need: xpForLevel(lv) };
}

// ---------- competitive rank ----------
export const RANK_TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Huss Master'] as const;
export function rankOf(rp: number) {
  const tier = Math.min(5, Math.floor(rp / 400));
  if (tier === 5) return { tier, name: 'Huss Master', division: '', label: 'Huss Master', pct: Math.min(1, (rp - 2000) / 1000) };
  const into = rp - tier * 400;
  const div = 4 - Math.floor(into / 100); // IV .. I
  const roman = ['', 'I', 'II', 'III', 'IV'][div];
  return { tier, name: RANK_TIERS[tier], division: roman, label: `${RANK_TIERS[tier]} ${roman}`, pct: (into % 100) / 100 };
}
export function rpDelta(rp: number, placement: number, total: number, kills: number) {
  const tier = Math.min(5, Math.floor(rp / 400));
  const place = total > 1 ? Math.round(((total - placement) / (total - 1)) * 44) : 0;
  const entry = 10 + tier * 4;
  return place - entry + kills * 5 + (placement === 1 ? 25 : 0);
}

// ---------- season ----------
export const SEASON = { name: 'Season 1 · Verdant Dawn', tiers: 30, xpPerTier: 600 };
export type SeasonReward = { kind: 'coins'; value: number } | { kind: 'title'; value: string } | { kind: 'item'; value: string };
export const SEASON_REWARDS: Record<number, SeasonReward> = {};
for (let t = 1; t <= SEASON.tiers; t++) SEASON_REWARDS[t] = { kind: 'coins', value: 40 + t * 5 };
Object.assign(SEASON_REWARDS, {
  3: { kind: 'item', value: 'col_teal' }, 5: { kind: 'title', value: 'Contender' }, 8: { kind: 'item', value: 'hair2' }, 10: { kind: 'item', value: 'hair4' },
  12: { kind: 'item', value: 'col_gold' }, 15: { kind: 'title', value: 'Verdant Vanguard' }, 18: { kind: 'item', value: 'hair3' }, 20: { kind: 'item', value: 'col_lilac' },
  25: { kind: 'title', value: 'Dawnbreaker' }, 30: { kind: 'title', value: 'Season Legend' },
});
export const seasonTier = (sxp: number) => Math.min(SEASON.tiers, Math.floor(sxp / SEASON.xpPerTier));

// ---------- weapon mastery ----------
export const MASTERY_XP = [0, 120, 400, 900, 1800, 3500];
export function masteryLevel(mxp: number) { let l = 0; while (l < 5 && mxp >= MASTERY_XP[l + 1]) l++; return l; }
export const masteryVariant = (lvl: number) => (lvl >= 5 ? 3 : lvl >= 3 ? 2 : lvl >= 1 ? 1 : 0);

// ---------- achievements ----------
type StatKey = keyof MatchStats | 'wins' | 'matches' | 'bestCombo' | 'masteredWeapons';
export interface Achievement { id: string; name: string; desc: string; stat: StatKey; goal: number; title: string }
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first_blood', name: 'First Blood', desc: 'Get your first elimination', stat: 'kills', goal: 1, title: 'Initiate' },
  { id: 'slayer', name: 'Slayer', desc: '50 eliminations', stat: 'kills', goal: 50, title: 'Slayer' },
  { id: 'centurion', name: 'Centurion', desc: '200 eliminations', stat: 'kills', goal: 200, title: 'Centurion' },
  { id: 'champion', name: 'Champion', desc: 'Win a match', stat: 'wins', goal: 1, title: 'Champion' },
  { id: 'dynasty', name: 'Dynasty', desc: 'Win 10 matches', stat: 'wins', goal: 10, title: 'Dynasty' },
  { id: 'iron_wall', name: 'Iron Wall', desc: 'Parry 10 attacks', stat: 'parries', goal: 10, title: 'Iron Wall' },
  { id: 'untouchable', name: 'Untouchable', desc: 'Parry 100 attacks', stat: 'parries', goal: 100, title: 'Untouchable' },
  { id: 'ghost', name: 'Ghost', desc: '25 perfect dodges', stat: 'perfects', goal: 25, title: 'Ghost' },
  { id: 'executioner', name: 'Executioner', desc: '10 finishers', stat: 'finishers', goal: 10, title: 'Executioner' },
  { id: 'combo_artist', name: 'Combo Artist', desc: 'Land an 8-hit combo', stat: 'bestCombo', goal: 8, title: 'Combo Artist' },
  { id: 'maestro', name: 'Maestro', desc: 'Land a 15-hit combo', stat: 'bestCombo', goal: 15, title: 'Maestro' },
  { id: 'earthshaker', name: 'Earthshaker', desc: '50 Huss-Smash hits', stat: 'smashHits', goal: 50, title: 'Earthshaker' },
  { id: 'blitz', name: 'Blitz', desc: '50 rush attack hits', stat: 'rushHits', goal: 50, title: 'Blitz' },
  { id: 'sky_dancer', name: 'Sky Dancer', desc: '100 hits on airborne enemies', stat: 'airHits', goal: 100, title: 'Sky Dancer' },
  { id: 'phoenix', name: 'Phoenix', desc: 'Use 5 Second Winds', stat: 'secondWinds', goal: 5, title: 'Phoenix' },
  { id: 'weaponmaster', name: 'Weaponmaster', desc: 'Reach mastery I with 8 weapons', stat: 'masteredWeapons', goal: 8, title: 'Weaponmaster' },
  { id: 'veteran', name: 'Veteran', desc: 'Play 25 matches', stat: 'matches', goal: 25, title: 'Veteran' },
];

// ---------- challenges ----------
interface ChallengeDef { id: string; text: string; stat: StatKey; goal: number; xp: number; max?: boolean }
const DAILY_POOL: ChallengeDef[] = [
  { id: 'd_hits', text: 'Land 60 hits', stat: 'hits', goal: 60, xp: 300 },
  { id: 'd_kills', text: 'Get 5 eliminations', stat: 'kills', goal: 5, xp: 350 },
  { id: 'd_parry', text: 'Parry 3 attacks', stat: 'parries', goal: 3, xp: 350 },
  { id: 'd_fin', text: 'Perform 2 finishers', stat: 'finishers', goal: 2, xp: 350 },
  { id: 'd_smash', text: 'Land 10 Huss-Smash hits', stat: 'smashHits', goal: 10, xp: 300 },
  { id: 'd_rush', text: 'Land 8 rush attacks', stat: 'rushHits', goal: 8, xp: 300 },
  { id: 'd_combo', text: 'Reach a 6-hit combo', stat: 'maxCombo', goal: 6, xp: 300, max: true },
  { id: 'd_win', text: 'Win a match', stat: 'wins', goal: 1, xp: 450 },
  { id: 'd_play', text: 'Play 3 matches', stat: 'matches', goal: 3, xp: 250 },
  { id: 'd_air', text: 'Hit 15 airborne enemies', stat: 'airHits', goal: 15, xp: 300 },
  { id: 'd_orbs', text: 'Collect 4 health orbs', stat: 'orbs', goal: 4, xp: 250 },
  { id: 'd_perfect', text: 'Perfect-dodge 3 attacks', stat: 'perfects', goal: 3, xp: 350 },
];
const WEEKLY_POOL: ChallengeDef[] = [
  { id: 'w_kills', text: 'Get 40 eliminations', stat: 'kills', goal: 40, xp: 1500 },
  { id: 'w_dmg', text: 'Deal 5,000 damage', stat: 'dmg', goal: 5000, xp: 1400 },
  { id: 'w_parry', text: 'Parry 25 attacks', stat: 'parries', goal: 25, xp: 1600 },
  { id: 'w_fin', text: 'Perform 15 finishers', stat: 'finishers', goal: 15, xp: 1600 },
  { id: 'w_wins', text: 'Win 3 matches', stat: 'wins', goal: 3, xp: 1800 },
  { id: 'w_smash', text: 'Land 60 Huss-Smash hits', stat: 'smashHits', goal: 60, xp: 1400 },
  { id: 'w_combo', text: 'Reach a 12-hit combo', stat: 'maxCombo', goal: 12, xp: 1500, max: true },
  { id: 'w_supply', text: 'Loot 3 supply drops', stat: 'supply', goal: 3, xp: 1400 },
];
const ALL_CHALLENGES = [...DAILY_POOL, ...WEEKLY_POOL];
export const challengeDef = (id: string) => ALL_CHALLENGES.find((c) => c.id === id);

function seeded(key: string) { let h = 2166136261; for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; }
function pick(pool: ChallengeDef[], key: string, n: number): ChallengeState[] {
  const r = seeded(key); const p = [...pool]; const out: ChallengeState[] = [];
  while (out.length < n && p.length) out.push({ id: p.splice(Math.floor(r() * p.length), 1)[0].id, progress: 0, done: false });
  return out;
}
export function periodKeys(now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const jan1 = Date.UTC(now.getUTCFullYear(), 0, 1);
  const week = `${now.getUTCFullYear()}-w${Math.floor((now.getTime() - jan1) / 604800000)}`;
  return { day, week };
}

/** Fill missing progression fields and roll challenge periods. */
export function ensureProfile(p: Profile) {
  p.rp ??= 0; p.seasonXp ??= 0; p.mastery ??= {}; p.achievements ??= []; p.totals ??= {}; p.bestCombo ??= 0; p.title ??= 'Rookie';
  const { day, week } = periodKeys();
  if (!p.daily || p.daily.key !== day) p.daily = { key: day, items: pick(DAILY_POOL, day, 3) };
  if (!p.weekly || p.weekly.key !== week) p.weekly = { key: week, items: pick(WEEKLY_POOL, week, 3) };
  syncUnlocks(p);
  return p;
}
export function syncUnlocks(p: Profile) {
  p.level = levelInfo(p.xp).level;
  for (const id of FREE_ITEMS()) if (!p.unlocked.includes(id)) p.unlocked.push(id);
  for (const s of SHOP) if (s.level && p.level >= s.level && !p.unlocked.includes(s.id)) p.unlocked.push(s.id);
  if (p.creator) {
    // the creator owns everything: every cosmetic, every weapon variant, every ability
    for (const s of SHOP) if (!p.unlocked.includes(s.id)) p.unlocked.push(s.id);
    p.mastery ??= {};
    for (const w of Object.keys(WEAPONS) as WeaponId[]) p.mastery[w] = Math.max(p.mastery[w] ?? 0, MASTERY_XP[5]);
    if (!p.title || p.title === 'Rookie') p.title = 'Creator';
  }
}
/** Level used for unlock gates (abilities). */
export const gateLevel = (p: Profile) => (p.creator ? 99 : p.level);
export function titlesFor(p: Profile) {
  const t = ['Rookie'];
  if (p.creator) {
    t.push('Creator');
    for (const a of ACHIEVEMENTS) t.push(a.title);
    for (const r of Object.values(SEASON_REWARDS)) if (r.kind === 'title') t.push(r.value);
    t.push('Legend Duelist');
    return [...new Set(t)];
  }
  for (const a of ACHIEVEMENTS) if (p.achievements?.includes(a.id)) t.push(a.title);
  const tier = seasonTier(p.seasonXp ?? 0);
  for (let i = 1; i <= tier; i++) { const r = SEASON_REWARDS[i]; if (r.kind === 'title') t.push(r.value); }
  const rk = rankOf(p.rp ?? 0); if (rk.tier >= 3) t.push(`${rk.name} Duelist`);
  return t;
}
function statValue(p: Profile, k: StatKey): number {
  if (k === 'wins') return p.wins; if (k === 'matches') return p.matches; if (k === 'bestCombo') return p.bestCombo ?? 0;
  if (k === 'masteredWeapons') return Object.values(p.mastery ?? {}).filter((x) => masteryLevel(x ?? 0) >= 1).length;
  return (p.totals?.[k as keyof MatchStats] as number) ?? 0;
}

export function emptyStats(): MatchStats {
  return { hits: 0, dmg: 0, kills: 0, finishers: 0, parries: 0, perfects: 0, smashHits: 0, rushHits: 0, airHits: 0, maxCombo: 0, breakers: 0, weaponHits: {}, weaponKills: {}, orbs: 0, secondWinds: 0, supply: 0 };
}

/** Apply a finished match to a profile. Returns what changed, for the results screen. */
export function applyMatch(p: Profile, m: { placement: number; total: number; kills: number; stats: MatchStats; ranked: boolean }): ProgressSummary {
  ensureProfile(p);
  const s = m.stats;
  const won = m.placement === 1;
  const levelBefore = p.level, rpBefore = p.rp!, tierBefore = seasonTier(p.seasonXp!);
  // --- XP: participation + placement + skill bonuses ---
  const breakdown: [string, number][] = [['Match played', 60]];
  const placeXp = m.total > 1 ? Math.round(((m.total - m.placement) / (m.total - 1)) * 150) : 0;
  if (placeXp) breakdown.push([`Placed #${m.placement}`, placeXp]);
  if (won) breakdown.push(['Victory', 250]);
  if (s.kills) breakdown.push([`${s.kills} eliminations`, s.kills * 35]);
  if (s.finishers) breakdown.push([`${s.finishers} finishers`, s.finishers * 40]);
  if (s.parries) breakdown.push([`${s.parries} parries`, s.parries * 20]);
  if (s.perfects) breakdown.push([`${s.perfects} perfect dodges`, s.perfects * 15]);
  if (s.maxCombo >= 5) breakdown.push([`${s.maxCombo}-hit combo`, s.maxCombo * 6]);
  if (s.smashHits) breakdown.push([`${s.smashHits} Huss-Smash hits`, s.smashHits * 5]);
  if (s.rushHits) breakdown.push([`${s.rushHits} rush hits`, s.rushHits * 4]);
  if (s.airHits) breakdown.push([`${s.airHits} air hits`, s.airHits * 2]);
  // --- totals + bests ---
  for (const k of ['hits', 'dmg', 'kills', 'finishers', 'parries', 'perfects', 'smashHits', 'rushHits', 'airHits', 'breakers', 'orbs', 'secondWinds', 'supply'] as const) p.totals![k] = ((p.totals![k] as number) ?? 0) + (s[k] as number);
  p.bestCombo = Math.max(p.bestCombo ?? 0, s.maxCombo);
  p.matches++; p.kills += s.kills; if (won) p.wins++;
  // --- challenges ---
  const completed: string[] = [];
  for (const list of [p.daily!.items, p.weekly!.items]) for (const c of list) {
    if (c.done) continue;
    const d = challengeDef(c.id); if (!d) continue;
    const v = d.stat === 'wins' ? (won ? 1 : 0) : d.stat === 'matches' ? 1 : ((s[d.stat as keyof MatchStats] as number) ?? 0);
    c.progress = d.max ? Math.max(c.progress, v) : c.progress + v;
    if (c.progress >= d.goal) { c.progress = d.goal; c.done = true; completed.push(d.text); breakdown.push([`Challenge: ${d.text}`, d.xp]); }
  }
  const xp = breakdown.reduce((a, [, v]) => a + v, 0);
  p.xp += xp; p.seasonXp! += xp;
  const coins = 15 + s.kills * 5 + (won ? 60 : 0) + completed.length * 40;
  p.coins += coins;
  // --- mastery ---
  const mastery: ProgressSummary['mastery'] = [];
  for (const w of Object.keys(WEAPONS) as WeaponId[]) {
    const gain = (s.weaponHits[w] ?? 0) * 2 + (s.weaponKills[w] ?? 0) * 40;
    if (!gain) continue;
    const before = masteryLevel(p.mastery![w] ?? 0);
    p.mastery![w] = (p.mastery![w] ?? 0) + gain;
    mastery.push({ w, before, after: masteryLevel(p.mastery![w]!) });
  }
  // --- rank ---
  if (m.ranked) p.rp = Math.max(0, p.rp! + rpDelta(p.rp!, m.placement, m.total, s.kills));
  // --- season rewards ---
  const tierAfter = seasonTier(p.seasonXp!);
  for (let t = tierBefore + 1; t <= tierAfter; t++) {
    const r = SEASON_REWARDS[t];
    if (r.kind === 'coins') p.coins += r.value;
    if (r.kind === 'item' && !p.unlocked.includes(r.value)) p.unlocked.push(r.value);
  }
  syncUnlocks(p);
  // --- achievements ---
  const unlockedNow: string[] = [];
  for (const a of ACHIEVEMENTS) if (!p.achievements!.includes(a.id) && statValue(p, a.stat) >= a.goal) { p.achievements!.push(a.id); unlockedNow.push(a.id); }
  return { xp, breakdown, coins, levelBefore, levelAfter: p.level, rpBefore, rpAfter: p.rp!, achievements: unlockedNow, challenges: completed, mastery, seasonTierBefore: tierBefore, seasonTierAfter: tierAfter };
}
