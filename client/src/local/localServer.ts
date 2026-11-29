// In-browser stand-in for the Socket.IO server, used by the standalone (offline) build.
// It runs the exact same authoritative Match simulation and bot AI as server/, against bots only.
import { ABILITIES, MAX_PLAYERS, type AbilityId, type ModeId } from '../../../shared/constants';
import { SHOP, FREE_ITEMS } from '../../../shared/shop';
import { EMOTES, isCreatorName, type EmoteId } from '../../../shared/cosmetics';
import type { MatchResult, Profile } from '../../../shared/types';
import { Match } from '../../../server/match';
import { applyMatch, ensureProfile, gateLevel, rankOf, syncUnlocks, titlesFor } from '../../../shared/progression';
import type { Difficulty } from '../../../server/bots';

type Fn = (...a: any[]) => void;
const SIZE: Record<ModeId, number> = { royale: MAX_PLAYERS, knockout: 8, dojo: 5, mayhem: 8 };
const KEY = 'hha_offline_profile';

function load(): Profile {
  try { const p = JSON.parse(localStorage.getItem(KEY) ?? ''); if (p?.id) return ensureProfile(p); } catch { /* fresh */ }
  return ensureProfile({
    id: 'local', token: 'local', name: `Fighter${Math.floor(Math.random() * 9000 + 1000)}`, level: 1, xp: 0, coins: 0, wins: 0, kills: 0, matches: 0,
    cosmetics: { character: 0, hair: 0, primary: '#A8E66A', accent: '#F3F6F2' },
    unlocked: FREE_ITEMS(),
  });
}
function persist(p: Profile) {
  p.creator = isCreatorName(p.name) || undefined; // standalone build: the creator is recognised by name
  syncUnlocks(p);
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage unavailable */ }
}

export function createLocalSocket() {
  const listeners = new Map<string, Set<Fn>>();
  const SID = 'local';
  const fire = (ev: string, data?: unknown) => listeners.get(ev)?.forEach((f) => f(data));
  const profile = load();
  persist(profile);
  let abilities: [AbilityId, AbilityId] = ['shockwave', 'blink'];
  let match: Match | null = null;
  let lobbyTimer: number | undefined;

  // minimal fake of the Socket.IO server surface Match uses
  const fakeIo = {
    to: () => ({ emit: (ev: string, data: unknown) => queueMicrotask(() => fire(ev, data)) }),
    sockets: { sockets: { get: () => ({ join() {} }) } },
  };

  const toast = (m: string) => setTimeout(() => fire('toast', m));
  const sendProfile = () => setTimeout(() => fire('profile', { ...profile }));

  const handlers: Record<string, (msg: any, ack?: Fn) => void> = {
    hello: (_m, ack) => ack?.({ ...profile }),
    'shop:list': (_m, ack) => ack?.(SHOP),
    leaderboard: (_m, ack) => ack?.({ online: false, entries: [{ name: profile.name, rp: profile.rp ?? 0, level: profile.level, wins: profile.wins, title: profile.title, you: true }] }),
    'profile:update': (msg) => {
      if (msg.name) profile.name = String(msg.name).replace(/[^\w\- ]/g, '').trim().slice(0, 16) || profile.name;
      if (typeof msg.title === 'string' && titlesFor(profile).includes(msg.title)) profile.title = msg.title;
      if (msg.cosmetics) {
        const c = msg.cosmetics, u = profile.unlocked;
        const has = (k: string, v: unknown) => SHOP.some((i) => i.kind === k && i.value === v && u.includes(i.id));
        if (has('character', c.character)) profile.cosmetics.character = c.character;
        if (has('hair', c.hair)) profile.cosmetics.hair = c.hair;
        if (has('color', c.primary)) profile.cosmetics.primary = c.primary;
        if (has('color', c.accent)) profile.cosmetics.accent = c.accent;
        if (typeof c.skin === 'string' && has('skin', c.skin)) profile.cosmetics.skin = c.skin;
      }
      persist(profile); sendProfile();
    },
    'shop:buy': (id) => {
      const item = SHOP.find((i) => i.id === id);
      if (!item || profile.unlocked.includes(id) || item.level) return;
      if (profile.coins < item.price) return toast('Not enough coins');
      profile.coins -= item.price; profile.unlocked.push(id); persist(profile); sendProfile(); toast(`Unlocked ${item.name}`);
    },
    'party:create': () => toast('Parties need the online server build'),
    'party:join': () => toast('Parties need the online server build'),
    'party:leave': () => {},
    'queue:join': (msg: { mode: ModeId; difficulty: Difficulty; abilities?: [AbilityId, AbilityId] }) => {
      if (match || lobbyTimer) return;
      if (Array.isArray(msg.abilities) && msg.abilities.every((a) => a in ABILITIES && ABILITIES[a].level <= gateLevel(profile)) && msg.abilities[0] !== msg.abilities[1]) abilities = msg.abilities;
      const mode = msg.mode, diff = msg.mode === 'dojo' ? 'hard' : msg.difficulty ?? 'normal';
      let left = mode === 'dojo' ? 1 : 3;
      const lobby = () => fire('lobby', {
        mode, startsIn: left,
        slots: Array.from({ length: SIZE[mode] }, (_, i) => (i === 0 ? { id: SID, name: profile.name, bot: false, ready: true } : { id: `b${i}`, name: 'AI Bot', bot: true, ready: true })),
      });
      lobby();
      lobbyTimer = window.setInterval(() => {
        left--;
        if (left > 0) return lobby();
        clearInterval(lobbyTimer); lobbyTimer = undefined;
        try { const ts = Number(localStorage.getItem('hha_timescale')); Match.timeScale = ts > 0 && ts <= 8 ? ts : 1; } catch { Match.timeScale = 1; }
        match = new Match(fakeIo as never, mode, [{ socketId: SID, profileId: profile.id, name: profile.name, cos: profile.cosmetics, abilities, mastery: profile.mastery, title: profile.title, rank: rankOf(profile.rp ?? 0).tier }], SIZE[mode], diff, onEnd);
        fire('match:start', { matchId: match.id, mode, you: `p_${SID}` });
        match.start();
      }, 1000);
    },
    'queue:leave': () => { clearInterval(lobbyTimer); lobbyTimer = undefined; fire('lobby', null); },
    dojo: (msg) => { const f = match?.humanBySocket(SID); if (match && f && match.mode === 'dojo') match.dojoCommand(f, msg); },
    emote: (id: EmoteId) => { const f = match?.humanBySocket(SID); if (match && f && id in EMOTES && (profile.unlocked.includes(`emote_${id}`) || profile.creator)) match.emote(f, id); },
    input: (inp) => { const f = match?.humanBySocket(SID); if (match && f?.alive) match.applyInput(f, inp); },
    'match:leave': () => { match?.stop(); match = null; },
  };

  function onEnd(m: Match, results: Map<string, MatchResult>) {
    const r = results.get(`p_${SID}`);
    if (!r) return;
    const summary = applyMatch(profile, { placement: r.placement, total: r.total, kills: r.kills, stats: r.stats, ranked: true });
    r.progress = summary; r.xp = summary.xp; r.coins = summary.coins;
    persist(profile); sendProfile();
    setTimeout(() => fire('match:end', r));
    void m;
  }

  const sock = {
    id: SID,
    connected: true,
    on(ev: string, fn: Fn) { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev)!.add(fn); if (ev === 'connect') setTimeout(() => {}); return sock; },
    off(ev: string, fn?: Fn) { if (fn) listeners.get(ev)?.delete(fn); else listeners.delete(ev); return sock; },
    removeAllListeners() { for (const k of [...listeners.keys()]) if (k !== 'snap') listeners.delete(k); return sock; },
    emit(ev: string, msg?: unknown, ack?: Fn) { const h = handlers[ev]; if (h) h(msg, typeof msg === 'function' ? (msg as Fn) : ack); return sock; },
  };
  return sock;
}
