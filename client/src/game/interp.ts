import { meta, snaps } from '../net';
import type { PlayerSnap } from '../../../shared/types';

export interface RenderPlayer extends PlayerSnap { rx: number; ry: number; rz: number; ryaw: number }

export const view = new Map<string, RenderPlayer>();
const INTERP_DELAY = 70; // ms

const lerpA = (a: number, b: number, t: number) => {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

/** Called once per frame: interpolates remote players between buffered snapshots; smooths the local player toward the newest state. */
export function updateView(dt: number) {
  if (!snaps.length) return;
  const now = performance.now();
  const target = now - INTERP_DELAY;
  let a = snaps[0], b = snaps[snaps.length - 1];
  for (let i = snaps.length - 1; i > 0; i--) {
    if (snaps[i - 1].at <= target) { a = snaps[i - 1]; b = snaps[i]; break; }
  }
  const t = b.at === a.at ? 1 : Math.max(0, Math.min(1, (target - a.at) / (b.at - a.at)));
  const newest = snaps[snaps.length - 1].s;
  const aMap = new Map(a.s.players.map((p) => [p.id, p]));
  const seen = new Set<string>();
  for (const pb of newest.players) {
    seen.add(pb.id);
    let rp = view.get(pb.id);
    if (pb.id === meta.you) {
      // local fighter: extrapolate from the newest snapshot using its velocity, then smooth out the error
      if (!rp) rp = { ...pb, rx: pb.x, ry: pb.y, rz: pb.z, ryaw: pb.yaw };
      const age = Math.min(0.1, (now - snaps[snaps.length - 1].at) / 1000);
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
      const bp = b.s.players.find((p) => p.id === pb.id) ?? pb;
      const ap = aMap.get(pb.id) ?? bp;
      const far = Math.hypot(bp.x - ap.x, bp.z - ap.z) > 6;
      const tt = far ? 1 : t;
      if (!rp) rp = { ...bp, rx: bp.x, ry: bp.y, rz: bp.z, ryaw: bp.yaw };
      Object.assign(rp, bp, {
        rx: ap.x + (bp.x - ap.x) * tt, ry: ap.y + (bp.y - ap.y) * tt, rz: ap.z + (bp.z - ap.z) * tt,
        ryaw: lerpA(ap.yaw, bp.yaw, tt),
      });
    }
    view.set(pb.id, rp);
  }
  for (const id of view.keys()) if (!seen.has(id)) view.delete(id);
}
