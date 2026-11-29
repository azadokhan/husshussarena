import { meta, snaps } from '../net';
import type { PlayerSnap } from '../../../shared/types';

export interface RenderPlayer extends PlayerSnap { rx: number; ry: number; rz: number; ryaw: number }

export const view = new Map<string, RenderPlayer>();

// Playback runs on the SERVER's game clock (snapshot.t), not on when packets happen to arrive, so a burst of
// late packets still plays back evenly. A small buffer (the delay) absorbs jitter; it grows on shaky
// connections and shrinks on good ones. If the buffer runs dry, fighters keep moving on their last
// velocity for a moment instead of freezing.
const clock = { offset: NaN, jitter: 0, delay: 0.08 };
export const playback = clock;

const lerpA = (a: number, b: number, t: number) => {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

function syncClock(nowS: number) {
  // offset = arrival time - server time. The smallest recent offset belongs to the fastest packet;
  // everything above it is network jitter.
  const newest = snaps[snaps.length - 1];
  const off = newest.at / 1000 - newest.s.t;
  if (Number.isNaN(clock.offset) || off < clock.offset - 0.5 || off > clock.offset + 1.5) { clock.offset = off; clock.jitter = 0.03; }
  else if (off < clock.offset) clock.offset = off; // a faster packet: tighten immediately
  else clock.offset += (off - clock.offset) * 0.002; // drift slowly upward (clock skew, server slow-down)
  let worst = 0;
  for (let i = Math.max(0, snaps.length - 20); i < snaps.length; i++) worst = Math.max(worst, snaps[i].at / 1000 - snaps[i].s.t - clock.offset);
  clock.jitter += (worst - clock.jitter) * (worst > clock.jitter ? 0.3 : 0.02);
  const want = Math.min(0.3, Math.max(0.06, clock.jitter * 1.15 + 0.045));
  clock.delay += (want - clock.delay) * 0.05;
  void nowS;
}

/** Called once per frame: interpolates remote players between buffered snapshots; smooths the local player toward the newest state. */
export function updateView(dt: number) {
  if (!snaps.length) return;
  const now = performance.now();
  syncClock(now / 1000);
  // where on the server timeline we are drawing right now
  const target = now / 1000 - clock.offset - clock.delay;
  let a = snaps[0], b = snaps[snaps.length - 1];
  for (let i = snaps.length - 1; i > 0; i--) {
    if (snaps[i - 1].s.t <= target) { a = snaps[i - 1]; b = snaps[i]; break; }
  }
  const span = b.s.t - a.s.t;
  const t = span <= 0 ? 1 : Math.max(0, Math.min(1, (target - a.s.t) / span));
  // buffer ran dry: extrapolate a little past the newest snapshot
  const ahead = Math.max(0, Math.min(0.25, target - b.s.t));
  const newest = snaps[snaps.length - 1].s;
  const aMap = new Map(a.s.players.map((p) => [p.id, p]));
  const bMap = b === snaps[snaps.length - 1] ? null : new Map(b.s.players.map((p) => [p.id, p]));
  const seen = new Set<string>();
  for (const pb of newest.players) {
    seen.add(pb.id);
    let rp = view.get(pb.id);
    if (pb.id === meta.you) {
      // local fighter: extrapolate from the newest snapshot using its velocity, then smooth out the error
      if (!rp) rp = { ...pb, rx: pb.x, ry: pb.y, rz: pb.z, ryaw: pb.yaw };
      const age = Math.min(0.12, (now - snaps[snaps.length - 1].at) / 1000);
      const ex = pb.x + (pb.vx ?? 0) * age, ez = pb.z + (pb.vz ?? 0) * age;
      const ey = pb.y + Math.max(0, (pb.vy ?? 0)) * age * 0.5;
      const k = Math.min(1, dt * 30), ky = Math.min(1, dt * 22);
      const jump = Math.hypot(ex - rp.rx, ez - rp.rz) > 6; // blink / respawn: snap
      Object.assign(rp, pb, {
        rx: jump ? ex : rp.rx + (ex - rp.rx) * k,
        ry: jump ? pb.y : rp.ry + (ey - rp.ry) * ky,
        rz: jump ? ez : rp.rz + (ez - rp.rz) * k,
        ryaw: lerpA(rp.ryaw, pb.yaw, Math.min(1, dt * 20)),
      });
    } else {
      const bp = (bMap ? bMap.get(pb.id) : pb) ?? pb;
      const ap = aMap.get(pb.id) ?? bp;
      const far = Math.hypot(bp.x - ap.x, bp.z - ap.z) > 6;
      const tt = far ? 1 : t;
      let x = ap.x + (bp.x - ap.x) * tt, y = ap.y + (bp.y - ap.y) * tt, z = ap.z + (bp.z - ap.z) * tt;
      if (ahead > 0 && bp.st !== 'dead') { x += (bp.vx ?? 0) * ahead; z += (bp.vz ?? 0) * ahead; y += Math.max(-2, (bp.vy ?? 0)) * ahead * 0.5; }
      if (!rp) rp = { ...bp, rx: x, ry: y, rz: z, ryaw: bp.yaw };
      // soften corrections when real data replaces a guess (no snapping)
      const err = Math.hypot(x - rp.rx, z - rp.rz);
      const s = err > 4 ? 1 : Math.min(1, dt * 25);
      Object.assign(rp, bp, {
        rx: rp.rx + (x - rp.rx) * s, ry: rp.ry + (y - rp.ry) * Math.min(1, dt * 25), rz: rp.rz + (z - rp.rz) * s,
        ryaw: lerpA(ap.yaw, bp.yaw, tt),
      });
    }
    view.set(pb.id, rp);
  }
  for (const id of view.keys()) if (!seen.has(id)) view.delete(id);
}
