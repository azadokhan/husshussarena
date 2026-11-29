// Player persistence. Uses PostgreSQL when DATABASE_URL is set, otherwise an in-memory store (local dev).
import pg from 'pg';
import crypto from 'node:crypto';
import type { Profile } from '../shared/types';
import { SHOP } from '../shared/shop';
import { ensureProfile, syncUnlocks } from '../shared/progression';
export { SHOP };

const pool = process.env.DATABASE_URL
  ? new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false } })
  : null;
const mem = new Map<string, Profile>();

export async function initDb() {
  if (!pool) { console.log('[db] DATABASE_URL not set — using in-memory profiles'); return; }
  await pool.query(`CREATE TABLE IF NOT EXISTS players (
    id TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL, data JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT now())`);
  console.log('[db] PostgreSQL ready');
}

function fresh(name: string): Profile {
  return {
    id: crypto.randomUUID(), token: crypto.randomBytes(24).toString('hex'), name, level: 1, xp: 0, coins: 0, wins: 0, kills: 0, matches: 0,
    cosmetics: { character: 0, hair: 0, primary: '#A8E66A', accent: '#F3F6F2' },
    unlocked: SHOP.filter((s) => s.price === 0 && !s.level && !s.creator).map((s) => s.id),
  };
}

// Online build: the creator is recognised by profile id (env OWNER_IDS=id1,id2), never by name.
const OWNERS = (process.env.OWNER_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const owner = (p: Profile) => { p.creator = OWNERS.includes(p.id) || undefined; return ensureProfile(p); };

export async function loadOrCreate(token: string | undefined, name: string): Promise<Profile> {
  if (token) {
    if (pool) {
      const r = await pool.query('SELECT data FROM players WHERE token=$1', [token]);
      if (r.rows[0]) return owner(r.rows[0].data as Profile);
    } else {
      for (const p of mem.values()) if (p.token === token) return owner(p);
    }
  }
  const p = owner(fresh(name));
  await save(p);
  return p;
}

export async function save(p: Profile) {
  syncUnlocks(p);
  if (pool) {
    await pool.query('INSERT INTO players (id, token, data) VALUES ($1,$2,$3) ON CONFLICT (id) DO UPDATE SET data=$3, updated_at=now()', [p.id, p.token, p]);
  } else mem.set(p.id, p);
}

export async function topPlayers(n: number): Promise<Profile[]> {
  if (pool) {
    const r = await pool.query("SELECT data FROM players ORDER BY COALESCE((data->>'rp')::int, 0) DESC, COALESCE((data->>'xp')::int, 0) DESC LIMIT $1", [n]);
    return r.rows.map((x) => x.data as Profile);
  }
  return [...mem.values()].sort((a, b) => (b.rp ?? 0) - (a.rp ?? 0) || b.xp - a.xp).slice(0, n);
}
