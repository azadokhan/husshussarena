// Server-side AI. Bots produce InputFrames exactly like humans do, so they use the same movement/combat rules.
import { WEAPONS, type WeaponId } from '../shared/constants';
import { hasFooting } from './physics';
import type { Fighter, Match } from './match';

export type Difficulty = 'easy' | 'normal' | 'hard';

interface Params { think: number; aggression: number; dodge: number; ability: number; combo: number; weaponPref: boolean; strafe: number }
const PARAMS: Record<Difficulty, Params> = {
  easy: { think: 0.45, aggression: 0.5, dodge: 0.0, ability: 0.0, combo: 0.3, weaponPref: false, strafe: 0 },
  normal: { think: 0.25, aggression: 0.75, dodge: 0.35, ability: 0.5, combo: 0.6, weaponPref: false, strafe: 0.3 },
  hard: { think: 0.12, aggression: 0.95, dodge: 0.6, ability: 0.85, combo: 0.9, weaponPref: true, strafe: 0.6 },
};

// weapon value for looting: base preference + rarity
const BASE_RANK: Record<WeaponId, number> = { fists: 0, dual: 3, axe: 3, staff: 3, katana: 4, hammer: 3, greatsword: 4, spear: 4, scythe: 3, gauntlets: 3, rapier: 3, mace: 3, odachi: 4, fans: 2, kusarigama: 3, tonfa: 3, raylaser: 4, plasma: 4, raillance: 4 };
const rankOf = (w: WeaponId, r: number) => (w === 'fists' ? 0 : BASE_RANK[w] + r * 1.5);

export interface BotBrain {
  diff: Difficulty;
  p: Params;
  thinkT: number;
  targetId: string | null;
  goal: { x: number; z: number } | null;
  stuckT: number;
  detourT: number; detourX: number; detourZ: number;
  lastX: number; lastZ: number;
  attackT: number;
  strafeDir: number;
  chargeT: number; parryT: number;
  emoteHold: number; // stand still and emote (after an elimination)
}

export function newBrain(diff: Difficulty): BotBrain {
  return { diff, p: PARAMS[diff], thinkT: Math.random() * 0.3, targetId: null, goal: null, stuckT: 0, detourT: 0, detourX: 0, detourZ: 0, lastX: 0, lastZ: 0, attackT: 0, strafeDir: Math.random() < 0.5 ? 1 : -1, chargeT: 0, parryT: 0, emoteHold: 0 };
}

const yawTo = (dx: number, dz: number) => Math.atan2(-dx, -dz);

export function botThink(f: Fighter, m: Match, dt = 1 / 30) {
  const b = f.brain!;
  const r30 = dt * 30; // per-tick random chances are tuned for 30 Hz
  const inp = f.input;
  if (b.emoteHold > 0) {
    b.emoteHold -= dt;
    inp.mx = 0; inp.mz = 0; inp.light = inp.heavy = inp.jump = inp.dash = inp.slide = inp.block = inp.ab1 = inp.ab2 = false; inp.hh = false; inp.sprint = false;
    return;
  }
  b.thinkT -= dt;
  b.attackT -= dt;

  // --- slow decisions ---
  if (b.thinkT <= 0) {
    b.thinkT = b.p.think * (0.7 + Math.random() * 0.6);
    let aliveN = 0;
    for (const o of m.fighters.values()) if (o.alive) aliveN++;
    let best: Fighter | null = null, bd = aliveN <= 4 ? 999 : 32;
    for (const o of m.fighters.values()) {
      if (o === f || !o.alive || o.role === 'dummy' || m.sameTeam(f, o)) continue;
      const d = Math.hypot(o.x - f.x, o.z - f.z) + Math.abs(o.y - f.y) * 2;
      if (d < bd) { bd = d; best = o; }
    }
    b.targetId = best?.id ?? null;

    const myRank = rankOf(f.weapon, f.rarity);
    const looting = m.liveTime < 45; // early game: gear up before hunting
    const wantWeapon = f.weapon === 'fists' || (b.p.weaponPref && myRank < 6) || (looting && myRank < 5);
    b.goal = null;
    if (m.zone && Math.hypot(f.x - m.zone.x, f.z - m.zone.z) > m.zone.r * 0.8) {
      b.goal = { x: m.zone.x, z: m.zone.z };
    } else if (wantWeapon && (!best || bd > (looting ? 4 : 7))) {
      let wb = null, wd = 30;
      for (const w of m.weapons) {
        const d = Math.hypot(w.x - f.x, w.z - f.z);
        if (!w.fall && d < wd && rankOf(w.w, w.r) > myRank) { wd = d; wb = w; }
      }
      if (wb) b.goal = { x: wb.x, z: wb.z };
    }
    if (!b.goal && !best) {
      const cx = m.zone?.x ?? 0, cz = m.zone?.z ?? 0, rr = (m.zone?.r ?? m.map.half) * 0.5;
      b.goal = { x: cx + (Math.random() - 0.5) * rr, z: cz + (Math.random() - 0.5) * rr };
    }
    if (Math.random() < 0.1) b.strafeDir *= -1;
  }

  // reset
  inp.mx = 0; inp.mz = 0; inp.sprint = false; inp.block = b.parryT > 0; inp.jh = true;
  b.parryT = Math.max(0, b.parryT - dt);
  if (b.chargeT > 0) { b.chargeT -= dt; inp.hh = b.chargeT > 0; } else inp.hh = false;

  const target = b.targetId ? m.fighters.get(b.targetId) : null;
  let mvx = 0, mvz = 0;

  if (b.goal && (!target || !target.alive || Math.hypot(target.x - f.x, target.z - f.z) > 7 || f.weapon === 'fists' && Math.hypot(b.goal.x - f.x, b.goal.z - f.z) < 6)) {
    mvx = b.goal.x - f.x; mvz = b.goal.z - f.z;
    inp.sprint = true;
    // pick up weapons when on top of them
    for (const w of m.weapons) if (!w.fall && Math.hypot(w.x - f.x, w.z - f.z) < 1.8 && rankOf(w.w, w.r) > rankOf(f.weapon, f.rarity)) inp.interact = true;
  } else if (target && target.alive) {
    const dx = target.x - f.x, dz = target.z - f.z, d = Math.hypot(dx, dz);
    const w = WEAPONS[f.weapon];
    const reach = w.light[0].range;
    inp.yaw = yawTo(dx, dz);
    if (d > reach * 0.85) {
      mvx = dx; mvz = dz; inp.sprint = d > 5;
      if (b.p.combo > 0.5 && d > 3.2 && d < 6.5 && Math.hypot(f.vx, f.vz) > 9.3 && b.attackT <= 0 && Math.random() < 0.25 * r30) { inp.light = true; b.attackT = 0.6; }
      if (target.y > f.y + 1.5 && d < 4) { inp.jump = Math.random() < 0.1 * r30; inp.jh = true; }
    } else {
      // in range: strafe a little and attack
      if (b.p.strafe && Math.random() < b.p.strafe * 0.1 * r30) { mvx = -dz * b.strafeDir; mvz = dx * b.strafeDir; }
      if (b.attackT <= 0 && !f.attack) {
        if (Math.random() < b.p.aggression) {
          // stunned target or a crowd: wind up a Huss-Smash (normal/hard); otherwise light/heavy
          if (b.p.ability > 0 && (target.stunT > 0.25 || Math.random() < 0.12 * b.p.ability) && f.grounded && !f.charging) { inp.heavy = true; inp.hh = true; b.chargeT = 0.45 + Math.random() * 0.8 * b.p.ability; }
          else if (Math.random() < 0.2) inp.heavy = true; else inp.light = true;
        }
        b.attackT = f.comboT > 0 && Math.random() < b.p.combo ? 0.05 : 0.35 + (1 - b.p.aggression) * 0.8;
      }
    }

    // react to incoming attack
    if (target.attack && d < target.attack.def.range + 1 && target.attack.t < target.attack.def.windup && b.p.dodge > 0) {
      const r = Math.random();
      if (r < b.p.dodge * 0.25) { inp.dash = true; mvx = -dz * b.strafeDir; mvz = dx * b.strafeDir; }
      else if (r < b.p.dodge * 0.5) { inp.block = true; b.parryT = 0.25; } // guard up right before impact = parry chance
    }

    // abilities
    if (b.p.ability > 0 && Math.random() < b.p.ability * 0.03 * r30) {
      let near = 0;
      for (const o of m.fighters.values()) if (o !== f && o.alive && Math.hypot(o.x - f.x, o.z - f.z) < 5) near++;
      for (const slot of [0, 1] as const) {
        if (f.cd[slot] > 0) continue;
        const ab = f.abilities[slot];
        const ok = (ab === 'shockwave' && near >= 1 && (near >= 2 || f.hp < 40)) || ((ab === 'uppercut' || ab === 'tornado' || ab === 'slam') && d < 3) || (ab === 'blink' && d > 5 && d < 10) || (ab === 'grapple' && d > 10 && d < 20);
        if (ok) { if (slot === 0) inp.ab1 = true; else inp.ab2 = true; break; }
      }
    }
  }

  // --- steering ---
  if (mvx || mvz) {
    const l = Math.hypot(mvx, mvz);
    let dx = mvx / l, dz = mvz / l;
    if (b.detourT > 0) { b.detourT -= dt; dx = b.detourX; dz = b.detourZ; }
    // ledge avoidance in floating maps
    if (!m.map.ground && !hasFooting(m.map, f.x + dx * 1.6, f.y, f.z + dz * 1.6, 8)) {
      // try turning
      const alt = [[-dz, dx], [dz, -dx], [-dx, -dz]].find(([ax, az]) => hasFooting(m.map, f.x + ax * 1.6, f.y, f.z + az * 1.6, 8));
      if (alt) { dx = alt[0]; dz = alt[1]; } else { dx = 0; dz = 0; }
    }
    if (!target || !target.alive || Math.hypot(target.x - f.x, target.z - f.z) > 7 || b.goal) {
      if (!(target && Math.hypot(target.x - f.x, target.z - f.z) < 3)) inp.yaw = yawTo(dx, dz);
    }
    // project desired world direction into the bot's own input frame
    const fx = -Math.sin(inp.yaw), fz = -Math.cos(inp.yaw), rx = Math.cos(inp.yaw), rz = -Math.sin(inp.yaw);
    inp.mz = dx * fx + dz * fz;
    inp.mx = dx * rx + dz * rz;

    // stuck detection -> jump, then detour
    const moved = Math.hypot(f.x - b.lastX, f.z - b.lastZ);
    if (moved < 0.05 && f.grounded) {
      b.stuckT += dt;
      if (b.stuckT > 0.25) inp.jump = true;
      if (b.stuckT > 0.7) { b.detourT = 0.7; const s = Math.random() < 0.5 ? 1 : -1; b.detourX = -dz * s; b.detourZ = dx * s; b.stuckT = 0; }
    } else b.stuckT = 0;
  }
  b.lastX = f.x; b.lastZ = f.z;
  // fall recovery in sky arena: double jump toward center when falling off
  if (!m.map.ground && !f.grounded && f.vy < -3 && !hasFooting(m.map, f.x, f.y, f.z, 20)) {
    inp.yaw = yawTo(-f.x, -f.z); inp.mz = 1; inp.mx = 0;
    if (f.jumps > 0) inp.jump = true; else if (f.dashCd <= 0) inp.dash = true;
  }
}
