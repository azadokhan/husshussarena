import { io, type Socket } from 'socket.io-client';
import type { Snapshot } from '../../shared/types';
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
socket.on('snap', (s: Snapshot) => {
  snaps.push({ at: performance.now(), s });
  if (snaps.length > 30) snaps.shift();
  for (const e of s.fx) fxQueue.push(e);
  snapSubs.forEach((f) => f(s));
});

export function latest(): Snapshot | null { return snaps.length ? snaps[snaps.length - 1].s : null; }
export function clearSnaps() { snaps.length = 0; fxQueue.length = 0; }
