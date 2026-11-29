import { io, type Socket } from 'socket.io-client';
import type { Snapshot } from '../../shared/types';
import { createLocalSocket } from './local/localServer';

export const OFFLINE = import.meta.env.VITE_OFFLINE === '1';
export const socket: Socket = OFFLINE ? (createLocalSocket() as unknown as Socket) : io(import.meta.env.VITE_SERVER_URL ?? undefined, { transports: ['websocket'], autoConnect: true });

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
