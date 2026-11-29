import { MOVE } from '../shared/constants';
import type { Box, MapDef } from '../shared/maps';

export interface Body {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  grounded: boolean;
  onPad: boolean;
  wallNx: number; wallNz: number; wallT: number; // last wall contact normal + time since
}

const STEP = 0.45; // auto step height
const VAULT = 1.35; // vault height when pushing into a ledge

/** Move a body with gravity and resolve collisions against the map's boxes. */
export function integrate(b: Body, map: MapDef, dt: number, wantDirX: number, wantDirZ: number) {
  b.vy -= MOVE.gravity * dt;
  if (b.vy < -45) b.vy = -45;
  b.wallT += dt;

  // sub-step to avoid tunnelling at dash speeds
  const steps = Math.max(1, Math.ceil((Math.hypot(b.vx, b.vz) * dt) / 0.3));
  const h = dt / steps;
  b.grounded = false;
  b.onPad = false;
  for (let s = 0; s < steps; s++) {
    b.x += b.vx * h;
    b.z += b.vz * h;
    b.y += b.vy * h;
    collide(b, map, wantDirX, wantDirZ);
  }

  if (map.ground && b.y <= 0) {
    b.y = 0;
    if (b.vy < 0) b.vy = 0;
    b.grounded = true;
  }
  if (map.ground) {
    const lim = map.half - MOVE.radius;
    if (b.x > lim) { b.x = lim; b.vx = Math.min(b.vx, 0); }
    if (b.x < -lim) { b.x = -lim; b.vx = Math.max(b.vx, 0); }
    if (b.z > lim) { b.z = lim; b.vz = Math.min(b.vz, 0); }
    if (b.z < -lim) { b.z = -lim; b.vz = Math.max(b.vz, 0); }
  }
}

function collide(b: Body, map: MapDef, wantX: number, wantZ: number) {
  const r = MOVE.radius;
  for (const box of map.boxes) {
    const top = box.y + box.h / 2;
    const bottom = box.y - box.h / 2;
    const minX = box.x - box.w / 2 - r, maxX = box.x + box.w / 2 + r;
    const minZ = box.z - box.d / 2 - r, maxZ = box.z + box.d / 2 + r;
    if (b.x <= minX || b.x >= maxX || b.z <= minZ || b.z >= maxZ) continue;
    if (b.y >= top + 0.001 || b.y + MOVE.height <= bottom) continue;

    // Landing on top (or stepping up a small lip)
    const innerX = b.x > box.x - box.w / 2 - r * 0.4 && b.x < box.x + box.w / 2 + r * 0.4;
    const innerZ = b.z > box.z - box.d / 2 - r * 0.4 && b.z < box.z + box.d / 2 + r * 0.4;
    if (b.vy <= 0.5 && b.y >= top - STEP && innerX && innerZ) {
      b.y = top;
      if (b.vy < 0) b.vy = 0;
      b.grounded = true;
      if (box.kind === 'pad') b.onPad = true;
      continue;
    }
    // Hitting the underside
    if (b.vy > 0 && b.y + MOVE.height - b.vy * 0.05 <= bottom + 0.05) {
      b.y = bottom - MOVE.height;
      b.vy = 0;
      continue;
    }
    // Side push-out along the axis of least penetration
    const px1 = b.x - minX, px2 = maxX - b.x, pz1 = b.z - minZ, pz2 = maxZ - b.z;
    const m = Math.min(px1, px2, pz1, pz2);
    let nx = 0, nz = 0;
    if (m === px1) { b.x = minX; nx = -1; }
    else if (m === px2) { b.x = maxX; nx = 1; }
    else if (m === pz1) { b.z = minZ; nz = -1; }
    else { b.z = maxZ; nz = 1; }

    // Vault: pushing into a ledge that's within vault height
    const pushing = wantX * -nx + wantZ * -nz > 0.5;
    if (pushing && top - b.y <= VAULT && top - b.y > STEP && box.kind !== 'trunk') {
      b.y = top;
      b.vy = Math.max(b.vy, 0);
      b.x -= nx * 0.3;
      b.z -= nz * 0.3;
      continue;
    }
    if (nx) b.vx = nx > 0 ? Math.max(b.vx, 0) : Math.min(b.vx, 0);
    if (nz) b.vz = nz > 0 ? Math.max(b.vz, 0) : Math.min(b.vz, 0);
    b.wallNx = nx; b.wallNz = nz; b.wallT = 0;
  }
}

/** Ray vs map boxes; returns hit distance or null. */
export function raycast(map: MapDef, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxD: number): number | null {
  let best: number | null = null;
  for (const box of map.boxes) {
    const t = rayBox(ox, oy, oz, dx, dy, dz, box);
    if (t !== null && t <= maxD && (best === null || t < best)) best = t;
  }
  if (map.ground && dy < 0) {
    const t = -oy / dy;
    if (t > 0 && t <= maxD && (best === null || t < best)) best = t;
  }
  return best;
}

function rayBox(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, b: Box): number | null {
  let tmin = 0, tmax = Infinity;
  const o = [ox, oy, oz], d = [dx, dy, dz];
  const mn = [b.x - b.w / 2, b.y - b.h / 2, b.z - b.d / 2], mx = [b.x + b.w / 2, b.y + b.h / 2, b.z + b.d / 2];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-8) {
      if (o[i] < mn[i] || o[i] > mx[i]) return null;
    } else {
      let t1 = (mn[i] - o[i]) / d[i], t2 = (mx[i] - o[i]) / d[i];
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }
  return tmin;
}

/** True when there is solid footing below (x,z) within `depth` of y. Used by bots to avoid ledges. */
export function hasFooting(map: MapDef, x: number, y: number, z: number, depth = 6): boolean {
  if (map.ground) return true;
  return raycast(map, x, y + 0.5, z, 0, -1, 0, depth + 0.5) !== null;
}

/** Whether a point lies inside any solid box (for blink). */
export function insideSolid(map: MapDef, x: number, y: number, z: number): boolean {
  for (const b of map.boxes) {
    if (Math.abs(x - b.x) < b.w / 2 + 0.2 && Math.abs(z - b.z) < b.d / 2 + 0.2 && y + 0.2 < b.y + b.h / 2 && y + MOVE.height > b.y - b.h / 2) return true;
  }
  return false;
}
