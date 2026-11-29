// The online game server as a Cloudflare Durable Object: one "Arena" instance holds every connection,
// runs matchmaking and all live matches (the same hub + Match simulation as the Node server),
// and keeps player profiles in its built-in SQLite storage.
import { DurableObject } from 'cloudflare:workers';
import { createHub, type HubDb, type HubIo, type HubSocket } from '../server/hub';
import type { Profile } from '../shared/types';
import { SHOP } from '../shared/shop';
import { ensureProfile, syncUnlocks } from '../shared/progression';
import { isCreatorName } from '../shared/cosmetics';

export interface Env {
  ARENA: DurableObjectNamespace<Arena>;
  ASSETS: Fetcher;
  OWNER_IDS?: string;
}

type Fn = (...a: any[]) => void;

/** One WebSocket connection, shaped like the slice of a Socket.IO socket the hub uses. */
class Conn implements HubSocket {
  id = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  private handlers = new Map<string, Fn[]>();
  rooms = new Set<string>();
  open = true;
  constructor(public ws: WebSocket, private arena: Arena) {}
  on(ev: string, fn: Fn) { const l = this.handlers.get(ev) ?? []; l.push(fn); this.handlers.set(ev, l); return this; }
  fire(ev: string, ...args: unknown[]) {
    for (const fn of this.handlers.get(ev) ?? []) {
      try { const r = fn(...args) as unknown; if (r instanceof Promise) r.catch((e) => console.error(ev, e)); } catch (e) { console.error(ev, e); }
    }
  }
  emit(ev: string, ...args: unknown[]) { this.sendRaw(JSON.stringify({ e: ev, a: args })); return this; }
  sendRaw(s: string) { if (!this.open) return; try { this.ws.send(s); } catch { /* closed */ } }
  join(room: string) { this.arena.join(this, room); return this; }
  leave(room: string) { this.arena.leave(this, room); return this; }
}

export class Arena extends DurableObject<Env> {
  private conns = new Map<string, Conn>();
  private rooms = new Map<string, Set<Conn>>();
  private profiles = new Map<string, Profile>(); // id -> profile
  private tokens = new Map<string, string>(); // token -> id
  private names = new Map<string, string>(); // lower-case name -> id
  private hub: ReturnType<typeof createHub>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const all = await ctx.storage.list<Profile>({ prefix: 'p:' });
      for (const p of all.values()) {
        this.profiles.set(p.id, p);
        this.tokens.set(p.token, p.id);
        this.names.set(p.name.toLowerCase(), p.id);
      }
    });
    const io: HubIo = {
      to: (room) => ({
        emit: (ev, data) => {
          const s = JSON.stringify({ e: ev, a: [data] });
          const direct = this.conns.get(room);
          if (direct) direct.sendRaw(s);
          for (const c of this.rooms.get(room) ?? []) if (c !== direct) c.sendRaw(s);
        },
      }),
      sockets: { sockets: { get: (id) => this.conns.get(id), has: (id) => this.conns.has(id) } },
    };
    this.hub = createHub(io, this.db());
  }

  join(c: Conn, room: string) { let s = this.rooms.get(room); if (!s) this.rooms.set(room, (s = new Set())); s.add(c); c.rooms.add(room); }
  leave(c: Conn, room: string) { this.rooms.get(room)?.delete(c); c.rooms.delete(room); if (this.rooms.get(room)?.size === 0) this.rooms.delete(room); }

  private owners() { return (this.env.OWNER_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean); }
  private markCreator(p: Profile) {
    // online names are unique, so whoever holds the creator's name is the creator (plus any OWNER_IDS)
    p.creator = isCreatorName(p.name) || this.owners().includes(p.id) || undefined;
  }

  /** A free display name (online names are unique, case-insensitive). */
  private uniqueName(wanted: string, id: string) {
    let name = wanted, k = name.toLowerCase(), i = 2;
    while (this.names.has(k) && this.names.get(k) !== id) { name = `${wanted.slice(0, 13)}${i++}`; k = name.toLowerCase(); }
    return name;
  }

  private db(): HubDb {
    const put = async (p: Profile) => { this.markCreator(p); syncUnlocks(p); this.profiles.set(p.id, p); await this.ctx.storage.put(`p:${p.id}`, p); };
    return {
      loadOrCreate: async (token, name) => {
        const known = token ? this.tokens.get(token) : undefined;
        const existing = known ? this.profiles.get(known) : undefined;
        if (existing) { this.markCreator(existing); return ensureProfile(existing); }
        const bytes = new Uint8Array(24); crypto.getRandomValues(bytes);
        const id = crypto.randomUUID();
        // claim a unique name before anything is saved, so nobody briefly holds the creator's name
        name = this.uniqueName(name, id);
        this.names.set(name.toLowerCase(), id);
        const p: Profile = ensureProfile({
          id, token: [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(''), name, level: 1, xp: 0, coins: 0, wins: 0, kills: 0, matches: 0,
          cosmetics: { character: 0, hair: 0, primary: '#A8E66A', accent: '#F3F6F2' },
          unlocked: SHOP.filter((s) => s.price === 0 && !s.level && !s.creator).map((s) => s.id),
        });
        this.tokens.set(p.token, p.id);
        await put(p);
        return p;
      },
      save: put,
      topPlayers: async (n) => [...this.profiles.values()].filter((p) => p.matches > 0).sort((a, b) => (b.rp ?? 0) - (a.rp ?? 0) || b.wins - a.wins).slice(0, n),
      claimName: async (p, wanted) => {
        const name = this.uniqueName(wanted, p.id), k = name.toLowerCase();
        const old = p.name.toLowerCase();
        if (this.names.get(old) === p.id && old !== k) this.names.delete(old);
        this.names.set(k, p.id);
        p.name = name;
        await put(p);
        return name;
      },
    };
  }

  async fetch(req: Request) {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    const c = new Conn(server, this);
    this.conns.set(c.id, c);
    server.addEventListener('message', (ev) => {
      if (typeof ev.data !== 'string' || ev.data.length > 16000) return;
      let m: { e?: unknown; a?: unknown; k?: unknown };
      try { m = JSON.parse(ev.data); } catch { return; }
      if (typeof m.e !== 'string' || !Array.isArray(m.a) || m.e === 'disconnect') return;
      const args = m.a as unknown[];
      if (typeof m.k === 'number') { const k = m.k; args.push((...res: unknown[]) => c.sendRaw(JSON.stringify({ r: k, a: res }))); }
      c.fire(m.e, ...args);
    });
    const close = () => {
      if (!c.open) return;
      c.open = false;
      c.fire('disconnect');
      for (const r of [...c.rooms]) this.leave(c, r);
      this.conns.delete(c.id);
    };
    server.addEventListener('close', close);
    server.addEventListener('error', close);
    this.hub.onConnection(c);
    c.emit('connect');
    return new Response(null, { status: 101, webSocket: client });
  }
}
