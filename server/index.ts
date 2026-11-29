import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Server, type Socket } from 'socket.io';
import { ABILITIES, LOBBY_FILL_SECONDS, MAX_PLAYERS, MODES, type AbilityId, type ModeId } from '../shared/constants';
import type { InputFrame, LobbyState, PartyState, Profile } from '../shared/types';
import { initDb, loadOrCreate, save, SHOP, topPlayers } from './db';
import { applyMatch, gateLevel, rankOf, titlesFor } from '../shared/progression';
import { EMOTES, type EmoteId } from '../shared/cosmetics';
import { Match, type HumanEntry } from './match';
import type { Difficulty } from './bots';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: process.env.CLIENT_ORIGIN ?? '*' } });

app.get('/health', (_req, res) => res.json({ ok: true, matches: matches.size, online: io.engine.clientsCount }));
const dist = path.resolve(__dirname, '../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/socket\.io).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// ---------- state ----------
interface Session { profile: Profile; partyCode: string | null; matchId: string | null; abilities: [AbilityId, AbilityId] }
const sessions = new Map<string, Session>(); // socket.id -> session
const matches = new Map<string, Match>();
const parties = new Map<string, { code: string; leader: string; members: string[] }>(); // members = socket ids
interface Lobby { mode: ModeId; difficulty: Difficulty; entries: { socketId: string }[]; startAt: number }
const lobbies = new Map<ModeId, Lobby>();

const MODE_SIZE: Record<ModeId, number> = { royale: MAX_PLAYERS, knockout: 8, dojo: 5 };

function cleanName(n: unknown) {
  const s = String(n ?? '').replace(/[^\w\- ]/g, '').trim().slice(0, 16);
  return s || `Fighter${Math.floor(Math.random() * 9000 + 1000)}`;
}

function publicProfile(p: Profile) { return p; }

function partyState(code: string): PartyState | null {
  const p = parties.get(code);
  if (!p) return null;
  return { code, leader: p.leader, members: p.members.map((id) => ({ id, name: sessions.get(id)?.profile.name ?? '?', ready: true })) };
}
function emitParty(code: string) {
  const st = partyState(code);
  const p = parties.get(code);
  if (!p) return;
  for (const m of p.members) io.to(m).emit('party', st);
}
function leaveParty(socketId: string) {
  const s = sessions.get(socketId);
  if (!s?.partyCode) return;
  const p = parties.get(s.partyCode);
  s.partyCode = null;
  if (!p) return;
  p.members = p.members.filter((m) => m !== socketId);
  io.to(socketId).emit('party', null);
  if (!p.members.length) { parties.delete(p.code); return; }
  if (p.leader === socketId) p.leader = p.members[0];
  emitParty(p.code);
}

function removeFromLobbies(socketId: string) {
  for (const l of lobbies.values()) l.entries = l.entries.filter((e) => e.socketId !== socketId);
}

function lobbyState(l: Lobby): LobbyState {
  const slots = l.entries.map((e) => ({ id: e.socketId, name: sessions.get(e.socketId)?.profile.name ?? '?', bot: false, ready: true }));
  const total = MODE_SIZE[l.mode];
  for (let i = slots.length; i < total; i++) slots.push({ id: `bot${i}`, name: 'AI Bot', bot: true, ready: true });
  return { mode: l.mode, slots, startsIn: Math.max(0, Math.ceil((l.startAt - Date.now()) / 1000)) };
}

setInterval(() => {
  for (const [mode, l] of lobbies) {
    l.entries = l.entries.filter((e) => io.sockets.sockets.has(e.socketId));
    if (!l.entries.length) { lobbies.delete(mode); continue; }
    const st = lobbyState(l);
    for (const e of l.entries) io.to(e.socketId).emit('lobby', st);
    if (Date.now() >= l.startAt || l.entries.length >= MODE_SIZE[mode]) startMatch(l);
  }
}, 500);

function startMatch(l: Lobby) {
  lobbies.delete(l.mode);
  const humans: HumanEntry[] = l.entries.slice(0, MODE_SIZE[l.mode]).map((e) => {
    const s = sessions.get(e.socketId)!;
    return { socketId: e.socketId, profileId: s.profile.id, name: s.profile.name, cos: s.profile.cosmetics, abilities: s.abilities, mastery: s.profile.mastery, title: s.profile.title, rank: rankOf(s.profile.rp ?? 0).tier };
  });
  const m = new Match(io, l.mode, humans, MODE_SIZE[l.mode], l.difficulty, onMatchEnd);
  matches.set(m.id, m);
  for (const h of humans) {
    const s = sessions.get(h.socketId)!;
    s.matchId = m.id;
    io.to(h.socketId).emit('match:start', { matchId: m.id, mode: l.mode, you: `p_${h.socketId}` });
  }
  m.start();
  const check = setInterval(() => { if (!m.interval) { clearInterval(check); matches.delete(m.id); } }, 2000);
  console.log(`[match] ${m.id} ${l.mode} humans=${humans.length} bots=${MODE_SIZE[l.mode] - humans.length}`);
}

async function onMatchEnd(m: Match, results: Map<string, import('../shared/types').MatchResult>) {
  for (const f of m.fighters.values()) {
    if (f.bot) continue;
    const r = results.get(f.id);
    if (!r) continue;
    const sess = f.socketId ? sessions.get(f.socketId) : null;
    const profile = sess?.profile;
    if (profile) {
      const summary = applyMatch(profile, { placement: r.placement, total: r.total, kills: r.kills, stats: r.stats, ranked: true });
      r.progress = summary; r.xp = summary.xp; r.coins = summary.coins;
      await save(profile).catch((e) => console.error(e));
      io.to(f.socketId!).emit('profile', publicProfile(profile));
    }
    if (f.socketId) io.to(f.socketId).emit('match:end', r);
  }
}

// ---------- sockets ----------
io.on('connection', (socket: Socket) => {
  socket.on('hello', async (msg: { token?: string; name?: string }, ack?: (p: Profile) => void) => {
    try {
      const profile = await loadOrCreate(typeof msg?.token === 'string' ? msg.token : undefined, cleanName(msg?.name));
      sessions.set(socket.id, { profile, partyCode: null, matchId: null, abilities: ['shockwave', 'blink'] });
      ack?.(publicProfile(profile));
      // reconnection: rejoin a live match this profile was in
      for (const m of matches.values()) {
        const f = m.humanByProfile(profile.id);
        if (f && f.alive && m.phase !== 'ended' && !f.connected) {
          f.socketId = socket.id; f.connected = true;
          socket.join(m.id);
          sessions.get(socket.id)!.matchId = m.id;
          socket.emit('match:start', { matchId: m.id, mode: m.mode, you: f.id });
        }
      }
    } catch (e) { console.error(e); }
  });

  socket.on('profile:update', async (msg: { name?: string; cosmetics?: Profile['cosmetics']; abilities?: [AbilityId, AbilityId]; title?: string }) => {
    const s = sessions.get(socket.id);
    if (!s) return;
    if (msg.name) s.profile.name = cleanName(msg.name);
    if (typeof msg.title === 'string' && titlesFor(s.profile).includes(msg.title)) s.profile.title = msg.title;
    if (msg.cosmetics) {
      const c = msg.cosmetics, u = s.profile.unlocked;
      const has = (kind: string, v: string | number) => SHOP.some((i) => i.kind === kind && i.value === v && u.includes(i.id));
      if (has('character', c.character)) s.profile.cosmetics.character = c.character;
      if (has('hair', c.hair)) s.profile.cosmetics.hair = c.hair;
      if (has('color', c.primary)) s.profile.cosmetics.primary = c.primary;
      if (has('color', c.accent)) s.profile.cosmetics.accent = c.accent;
      if (typeof c.skin === 'string' && has('skin', c.skin)) s.profile.cosmetics.skin = c.skin;
    }
    if (Array.isArray(msg.abilities) && msg.abilities.every((a) => a in ABILITIES && ABILITIES[a].level <= gateLevel(s.profile)) && msg.abilities[0] !== msg.abilities[1]) s.abilities = [msg.abilities[0], msg.abilities[1]];
    await save(s.profile).catch(() => {});
    socket.emit('profile', s.profile);
  });

  socket.on('shop:buy', async (id: string) => {
    const s = sessions.get(socket.id);
    const item = SHOP.find((i) => i.id === id);
    if (!s || !item || s.profile.unlocked.includes(id) || item.level) return;
    if (s.profile.coins < item.price) return socket.emit('toast', 'Not enough coins');
    s.profile.coins -= item.price;
    s.profile.unlocked.push(id);
    await save(s.profile).catch(() => {});
    socket.emit('profile', s.profile);
    socket.emit('toast', `Unlocked ${item.name}`);
  });
  socket.on('shop:list', (ack?: (x: typeof SHOP) => void) => ack?.(SHOP));
  socket.on('leaderboard', async (ack?: (x: unknown) => void) => {
    const me = sessions.get(socket.id)?.profile;
    const top = await topPlayers(50).catch(() => []);
    ack?.({ online: true, entries: top.map((p) => ({ name: p.name, rp: p.rp ?? 0, level: p.level, wins: p.wins, title: p.title, you: p.id === me?.id })) });
  });

  socket.on('party:create', () => {
    const s = sessions.get(socket.id);
    if (!s) return;
    leaveParty(socket.id);
    const code = Math.random().toString(36).slice(2, 7).toUpperCase();
    parties.set(code, { code, leader: socket.id, members: [socket.id] });
    s.partyCode = code;
    emitParty(code);
  });
  socket.on('party:join', (code: string) => {
    const s = sessions.get(socket.id);
    const p = parties.get(String(code).toUpperCase().trim());
    if (!s) return;
    if (!p) return socket.emit('toast', 'Party not found');
    if (p.members.length >= 4) return socket.emit('toast', 'Party is full');
    leaveParty(socket.id);
    p.members.push(socket.id);
    s.partyCode = p.code;
    emitParty(p.code);
  });
  socket.on('party:leave', () => leaveParty(socket.id));

  socket.on('queue:join', (msg: { mode: ModeId; difficulty: Difficulty; abilities?: [AbilityId, AbilityId] }) => {
    const s = sessions.get(socket.id);
    if (s?.matchId && !matches.has(s.matchId)) s.matchId = null;
    if (!s || s.matchId || !(msg?.mode in MODES)) return;
    const diff: Difficulty = ['easy', 'normal', 'hard'].includes(msg.difficulty) ? msg.difficulty : 'normal';
    if (Array.isArray(msg.abilities) && msg.abilities.every((a) => a in ABILITIES && ABILITIES[a].level <= gateLevel(s.profile)) && msg.abilities[0] !== msg.abilities[1]) s.abilities = msg.abilities;
    if (msg.mode === 'dojo') {
      // private training room: start immediately with just this player (Master + dummies fill the rest)
      removeFromLobbies(socket.id);
      startMatch({ mode: 'dojo', difficulty: 'hard', entries: [{ socketId: socket.id }], startAt: Date.now() });
      return;
    }
    let group = [socket.id];
    if (s.partyCode) {
      const p = parties.get(s.partyCode)!;
      if (p.leader !== socket.id) return socket.emit('toast', 'Only the party leader can start matchmaking');
      group = p.members.filter((m) => { const ms = sessions.get(m); return ms && (!ms.matchId || !matches.has(ms.matchId)); });
      group.forEach((m) => { sessions.get(m)!.matchId = null; });
    }
    let l = lobbies.get(msg.mode);
    if (!l || l.entries.length + group.length > MODE_SIZE[msg.mode]) {
      if (l) startMatch(l);
      l = { mode: msg.mode, difficulty: diff, entries: [], startAt: Date.now() + LOBBY_FILL_SECONDS * 1000 };
      lobbies.set(msg.mode, l);
    }
    for (const id of group) { removeFromLobbies(id); l.entries.push({ socketId: id }); io.to(id).emit('lobby', lobbyState(l)); }
  });
  socket.on('queue:leave', () => {
    removeFromLobbies(socket.id);
    socket.emit('lobby', null);
  });

  socket.on('emote', (id: string) => {
    const s = sessions.get(socket.id);
    if (!s?.matchId) return;
    const m = matches.get(s.matchId);
    const f = m?.humanBySocket(socket.id);
    if (m && f && id in EMOTES && (s.profile.unlocked.includes(`emote_${id}`) || s.profile.creator)) m.emote(f, id as EmoteId);
  });
  socket.on('input', (inp: InputFrame) => {
    const s = sessions.get(socket.id);
    if (!s?.matchId) return;
    const m = matches.get(s.matchId);
    const f = m?.humanBySocket(socket.id);
    if (m && f && f.alive) m.applyInput(f, inp);
  });

  socket.on('dojo', (msg: { kind: string; mode?: string; demo?: string; w?: string }) => {
    const s = sessions.get(socket.id);
    const m = s?.matchId ? matches.get(s.matchId) : null;
    const f = m?.humanBySocket(socket.id);
    if (m && f && m.mode === 'dojo') m.dojoCommand(f, msg);
  });

  socket.on('match:leave', () => {
    const s = sessions.get(socket.id);
    if (!s?.matchId) return;
    const m = matches.get(s.matchId);
    if (m?.mode === 'dojo') { m.stop(); matches.delete(m.id); }
    const f = m?.humanBySocket(socket.id);
    if (f) { f.connected = false; f.socketId = null; }
    socket.leave(s.matchId);
    s.matchId = null;
  });

  socket.on('disconnect', () => {
    const s = sessions.get(socket.id);
    removeFromLobbies(socket.id);
    leaveParty(socket.id);
    if (s?.matchId) {
      const dm = matches.get(s.matchId);
      if (dm?.mode === 'dojo') { dm.stop(); matches.delete(dm.id); }
      const f = matches.get(s.matchId)?.humanBySocket(socket.id);
      if (f) { f.connected = false; f.input = { ...f.input, mx: 0, mz: 0, block: false, sprint: false }; }
    }
    sessions.delete(socket.id);
  });
});

const PORT = Number(process.env.PORT ?? 3001);
initDb().then(() => server.listen(PORT, () => console.log(`HUSSS HUSS ARENA server on :${PORT}`)));
