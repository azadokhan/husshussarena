import { io, type Socket } from 'socket.io-client';
import type { Snapshot, PlayerSnap } from '../../shared/types';
import { createLocalSocket } from './local/localServer';
import { createWsSocket } from './wsSocket';

// Transports: 'offline' = in-browser server vs bots (artifact build), 'ws' = Cloudflare Durable Object server
// at /ws with automatic offline fallback (Cloudflare build), default = Socket.IO to the Node server.
const NET = import.meta.env.VITE_OFFLINE === '1' ? 'offline' : import.meta.env.VITE_NET === 'ws' ? 'ws' : 'io';
const wsUrl = () => import.meta.env.VITE_WS_URL || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
export const socket: Socket = NET === 'offline'
  ? (createLocalSocket() as unknown as Socket)
  : NET === 'ws'
    ? (createWsSocket(wsUrl(), createLocalSocket) as unknown as Socket)
    : io(import.meta.env.VITE_SERVER_URL ?? undefined, { transports: ['websocket'], autoConnect: true });
/** True when matches run in this browser against bots (no online server). */
export const isOffline = () => NET === 'offline' || !!(socket as unknown as { offline?: boolean }).offline;

/** Snapshot buffer for interpolation. Stores receive time with each snapshot. */
export const snaps: { at: number; s: Snapshot }[] = [];
export const fxQueue: Snapshot['fx'] = [];
export const meta = { you: '' };

/** Extra listeners (Dojo lesson tracking) that see every snapshot and fx event. */
export const snapSubs = new Set<(s: Snapshot) => void>();
/** Network diagnostics for the F3 readout. */
export const netDiag = { rtt: 0, gaps: [] as number[], lastAt: 0, sentAt: new Map<number, number>(), tps: 0 };
// static per-player fields (name, outfit, abilities...) arrive once a second; fill them into the light snapshots
const statics = new Map<string, Partial<PlayerSnap>>();
const STATIC_KEYS = ['n', 'bot', 'cos', 'ab', 'ti', 'rk', 'ro', 'tm'] as const;
const FALLBACK: Partial<PlayerSnap> = { n: '…', bot: true, cos: { character: 0, hair: 0, primary: '#A8E66A', accent: '#F3F6F2' }, ab: ['shockwave', 'blink'] };

socket.on('snap', (s: Snapshot) => {
  const now = performance.now();
  for (const p of s.players) {
    if (p.cos) { const st: Partial<PlayerSnap> = {}; for (const k of STATIC_KEYS) (st as Record<string, unknown>)[k] = p[k]; statics.set(p.id, st); }
    else Object.assign(p, statics.get(p.id) ?? FALLBACK);
  }
  if (netDiag.lastAt) { netDiag.gaps.push(now - netDiag.lastAt); if (netDiag.gaps.length > 90) netDiag.gaps.shift(); }
  netDiag.lastAt = now;
  const sent = netDiag.sentAt.get(s.ack);
  if (sent) { const r = now - sent; netDiag.rtt = netDiag.rtt ? netDiag.rtt * 0.85 + r * 0.15 : r; }
  snaps.push({ at: now, s });
  if (snaps.length > 30) snaps.shift();
  for (const e of s.fx) fxQueue.push(e);
  snapSubs.forEach((f) => f(s));
});

export function latest(): Snapshot | null { return snaps.length ? snaps[snaps.length - 1].s : null; }
export function clearSnaps() { snaps.length = 0; fxQueue.length = 0; statics.clear(); }
socket.on('stats', (st: { tps?: number }) => { netDiag.tps = st.tps ?? 0; });
