import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { fxQueue, meta } from '../net';
import { hudBus } from '../ui/hudBus';
import { PALETTE, fxTextures } from './materials';
import { addTrauma, burst, fxState, particleQueue, type ParticleKind } from './fxState';
import { view } from './interp';
import { Q, settings } from './settings';
import { WEAPONS, type WeaponId } from '../../../shared/constants';
import { sfx } from './audio';
import { DEMOS, type DemoId } from '../../../shared/dojo';

// ---------- sprite effects (slashes, stars, rings, ground decals) ----------
type SpriteKind = 'slash' | 'star' | 'ring' | 'ground' | 'hex' | 'glow' | 'pillar';
interface Sfx { kind: SpriteKind; x: number; y: number; z: number; t: number; life: number; color: string; size: number; rot: number; grow: number }
const MAX_SPRITES = 72;
const TEX: Record<SpriteKind, THREE.Texture> = { slash: fxTextures.slash, star: fxTextures.star, ring: fxTextures.ring, ground: fxTextures.ring, hex: fxTextures.hex, glow: fxTextures.glow, pillar: fxTextures.glow };

// ---------- world-space damage numbers ----------
type NumKind = 'dealt' | 'big' | 'taken' | 'blocked';
interface Num { x: number; y: number; z: number; t: number; vx: number; kind: NumKind; text: string }
const numQueue: Num[] = [];
export function damageNumber(x: number, y: number, z: number, d: number, kind: NumKind) {
  numQueue.push({ x: x + (Math.random() - 0.5) * 0.6, y, z: z + (Math.random() - 0.5) * 0.6, t: 0, vx: (Math.random() - 0.5) * 1.2, kind, text: kind === 'blocked' ? 'BLOCKED' : kind === 'taken' ? `-${Math.round(d)}` : String(Math.round(d)) });
}
const NUM_MAX = 20;
function DamageNumbers() {
  const pool = useMemo(() => Array.from({ length: NUM_MAX }, () => {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 96;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false });
    const sp = new THREE.Sprite(mat); sp.visible = false; sp.renderOrder = 20;
    return { cv, tex, mat, sp, n: null as Num | null };
  }), []);
  const root = useRef<THREE.Group>(null!);
  useEffect(() => { pool.forEach((p) => root.current.add(p.sp)); }, [pool]);
  useFrame((_, dt) => {
    while (numQueue.length) {
      const n = numQueue.shift()!;
      const slot = pool.find((p) => !p.n) ?? pool.reduce((a, b) => ((a.n?.t ?? 0) > (b.n?.t ?? 0) ? a : b));
      slot.n = n;
      const c = slot.cv.getContext('2d')!;
      c.clearRect(0, 0, 256, 96);
      const size = n.kind === 'big' ? 78 : n.kind === 'blocked' ? 40 : n.kind === 'taken' ? 46 : 60;
      c.font = `900 ${size}px Outfit, system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineJoin = 'round'; c.lineWidth = 12; c.strokeStyle = '#202720'; c.strokeText(n.text, 128, 50);
      c.fillStyle = n.kind === 'big' ? '#A8E66A' : n.kind === 'taken' ? '#F3F6F2' : '#FFFFFF'; c.fillText(n.text, 128, 50);
      slot.tex.needsUpdate = true;
    }
    for (const p of pool) {
      const n = p.n;
      if (!n) { p.sp.visible = false; continue; }
      n.t += dt;
      const life = n.kind === 'big' ? 1.0 : 0.8;
      if (n.t > life) { p.n = null; p.sp.visible = false; continue; }
      const k = n.t / life;
      const pop = n.t < 0.08 ? 1.7 - (n.t / 0.08) * 0.7 : 1;
      const base = n.kind === 'big' ? 1.25 : n.kind === 'taken' ? 0.75 : 1;
      p.sp.visible = true;
      p.sp.position.set(n.x + n.vx * n.t, n.y + 1.3 * (1 - (1 - k) * (1 - k)), n.z);
      p.sp.scale.set(1.6 * base * pop, 0.6 * base * pop, 1);
      p.mat.opacity = k < 0.65 ? 1 : 1 - (k - 0.65) / 0.35;
    }
  });
  return <group ref={root} />;
}

// ---------- particles ----------
interface P { kind: ParticleKind; x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; life: number; s: number; c: THREE.Color; rx: number; ry: number }
const MAX_P = 420;

// Weapon-specific impact signatures (presentation only).
function impact(w: WeaponId, x: number, y: number, z: number, dmg: number, add: (k: SpriteKind, life: number, color: string, size: number, o?: Partial<Sfx>) => void, dirX: number, dirZ: number) {
  const heavy = dmg >= 16;
  const m = heavy ? 1.5 : 1;
  switch (w) {
    case 'katana':
      add('slash', 0.18, PALETTE.white, 2.1 * m, { rot: Math.random() * Math.PI });
      add('slash', 0.22, PALETTE.green, 1.6 * m, { rot: Math.random() * Math.PI });
      burst({ kind: 'spark', x, y, z, n: 10, color: PALETTE.white, speed: 9, dirX, dirZ });
      break;
    case 'dual':
      add('slash', 0.14, PALETTE.green, 1.3, { rot: 0.6 }); add('slash', 0.14, PALETTE.white, 1.3, { rot: -0.6 });
      burst({ kind: 'spark', x, y, z, n: 8, color: PALETTE.green, speed: 8, dirX, dirZ });
      break;
    case 'hammer':
      add('star', 0.22, PALETTE.white, 2.6 * m); add('ground', 0.5, PALETTE.off, 4 * m, { y: y - 1.0 });
      burst({ kind: 'debris', x, y: y - 0.8, z, n: 14, color: PALETTE.dark, speed: 7 });
      burst({ kind: 'dust', x, y: y - 0.9, z, n: 10, speed: 4 });
      break;
    case 'staff':
      add('glow', 0.3, PALETTE.green, 2.4 * m); add('ring', 0.32, PALETTE.green, 2.2 * m);
      burst({ kind: 'energy', x, y, z, n: 14, color: PALETTE.green, speed: 6 });
      break;
    case 'axe':
      add('slash', 0.24, PALETTE.off, 2.6 * m, { rot: Math.PI * 0.15 }); add('star', 0.16, PALETTE.white, 1.4 * m);
      burst({ kind: 'debris', x, y, z, n: 8, color: PALETTE.off, speed: 7, dirX, dirZ });
      break;
    case 'greatsword': case 'odachi':
      add('slash', 0.26, PALETTE.white, 3.0 * m, { rot: Math.random() * Math.PI }); add('slash', 0.2, PALETTE.green, 2.2 * m, { rot: Math.random() * Math.PI });
      burst({ kind: 'spark', x, y, z, n: 12, color: PALETTE.white, speed: 10, dirX, dirZ });
      break;
    case 'spear': case 'rapier':
      add('star', 0.14, PALETTE.white, 1.2 * m, { rot: Math.atan2(dirX, dirZ) }); add('ring', 0.18, PALETTE.green, 1.0 * m);
      burst({ kind: 'spark', x, y, z, n: 9, color: PALETTE.white, speed: 12, dirX, dirZ });
      break;
    case 'scythe': case 'kusarigama':
      add('slash', 0.26, PALETTE.dark, 2.6 * m, { rot: Math.random() * Math.PI }); add('glow', 0.2, PALETTE.green, 1.6 * m);
      burst({ kind: 'energy', x, y, z, n: 10, color: PALETTE.green, speed: 5 });
      break;
    case 'mace':
      add('star', 0.2, PALETTE.white, 2.0 * m); add('hex', 0.25, PALETTE.green, 1.4 * m);
      burst({ kind: 'debris', x, y, z, n: 8, color: PALETTE.off, speed: 6, dirX, dirZ });
      break;
    case 'fans':
      add('ring', 0.3, PALETTE.green, 2.6 * m); add('ring', 0.24, PALETTE.white, 1.8 * m);
      burst({ kind: 'leaf', x, y, z, n: 12, color: PALETTE.green, speed: 9 });
      break;
    case 'gauntlets':
      add('star', 0.16, PALETTE.green, 1.6 * m); add('ring', 0.2, PALETTE.white, 1.3 * m);
      burst({ kind: 'spark', x, y, z, n: 8, color: PALETTE.green, speed: 8, dirX, dirZ });
      break;
    default:
      add('star', 0.16, PALETTE.white, 1.4 * m); add('ring', 0.2, PALETTE.green, 1.2 * m);
      burst({ kind: 'spark', x, y, z, n: 6, color: PALETTE.white, speed: 7, dirX, dirZ });
  }
}

export function Effects() {
  const sprites = useRef<Sfx[]>([]);
  const spriteMeshes = useRef<THREE.Mesh[]>([]);
  const parts = useRef<P[]>([]);
  const inst = useRef<THREE.InstancedMesh>(null!);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  useEffect(() => { inst.current?.setColorAt(0, new THREE.Color(1, 1, 1)); }, []);
  const pmat = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false }), []);
  const pgeo = useMemo(() => new THREE.IcosahedronGeometry(0.08, 0), []);
  const spriteMats = useMemo(() => Array.from({ length: MAX_SPRITES }, () => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })), []);
  const geo = useMemo(() => new THREE.PlaneGeometry(1, 1), []);

  useFrame(({ camera }, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const now = performance.now();
    const pf = Q(settings.get().quality).particles;
    fxState.slowmo = Math.max(0, fxState.slowmo - dt);

    // --- translate server fx events into presentation ---
    while (fxQueue.length) {
      const e = fxQueue.shift()!;
      const add = (kind: SpriteKind, life: number, color: string, size: number, o: Partial<Sfx> = {}) => sprites.current.push({ kind, x: e.x, y: e.y, z: e.z, t: 0, life, color, size, rot: 0, grow: 1, ...o });
      const mine = e.a === meta.you || e.v === meta.you;
      const att = e.a ? view.get(e.a) : undefined;
      const dirX = att ? e.x - att.rx : 0, dirZ = att ? e.z - att.rz : 0;
      switch (e.t) {
        case 'hit': case 'finisher': {
          const dmg = e.d ?? 8;
          const fin = e.t === 'finisher';
          impact(e.w ?? att?.w ?? 'fists', e.x, e.y, e.z, dmg, add, dirX, dirZ);
          if (fin) {
            add('slash', 0.45, PALETTE.white, 5.5, { rot: 0.8 }); add('slash', 0.45, PALETTE.green, 5.5, { rot: -0.8 }); add('pillar', 0.7, PALETTE.green, 2.6, { y: e.y + 1 }); add('ground', 0.7, PALETTE.white, 8, { y: e.y - 1 });
            burst({ kind: 'energy', x: e.x, y: e.y, z: e.z, n: 40, color: PALETTE.green, speed: 10 });
            sfx.finisher(e);
            if (mine || Math.hypot(camera.position.x - e.x, camera.position.z - e.z) < 14) { fxState.slowmo = 0.55; addTrauma(0.55); fxState.fovKick = 7; }
            if (e.a === meta.you) hudBus.emit('callout', { text: 'FINISHER', big: true });
          }
          if (e.k === 'guardbreak' && e.a === meta.you) hudBus.emit('callout', { text: 'GUARD BREAK' });
          const stop = Math.min(fin ? 260 : 150, 45 + dmg * 3.5);
          if (e.a) fxState.hitstop.set(e.a, now + stop);
          if (e.v) { fxState.hitstop.set(e.v, now + stop); fxState.flash.set(e.v, now + 90); fxState.hitAnim.set(e.v, now); }
          sfx.hit(att?.w ?? 'fists', dmg, e, mine);
          if (mine) { addTrauma(dmg >= 16 ? 0.45 : 0.22); fxState.fovKick = dmg >= 16 ? 5 : 2; }
          if (e.a === meta.you) { hudBus.emit('hitmarker', { heavy: dmg >= 16, kill: false }); damageNumber(e.x, e.y + 0.9, e.z, dmg, dmg >= 16 ? 'big' : 'dealt'); }
          if (e.v === meta.you) {
            damageNumber(e.x, e.y + 0.7, e.z, dmg, 'taken');
            const me = view.get(meta.you);
            hudBus.emit('hurt', { dmg, ang: att && me ? Math.atan2(att.rx - me.rx, att.rz - me.rz) : null });
          }
          break;
        }
        case 'block':
          add('hex', 0.28, PALETTE.white, 1.5); burst({ kind: 'spark', x: e.x, y: e.y, z: e.z, n: 8, color: PALETTE.white, speed: 6 });
          if (e.v) fxState.blockAnim.set(e.v, now);
          sfx.block(e);
          if (e.k === 'break') { add('star', 0.3, PALETTE.white, 3); burst({ kind: 'debris', x: e.x, y: e.y, z: e.z, n: 10, color: PALETTE.off, speed: 7 }); }
          if (e.a === meta.you) damageNumber(e.x, e.y + 0.9, e.z, 0, 'blocked');
          if (e.a) fxState.hitstop.set(e.a, now + 70);
          if (mine) addTrauma(0.1);
          break;
        case 'shockwave':
          add('ground', 0.55, PALETTE.green, 13, { y: e.y - 0.4 }); add('ring', 0.4, PALETTE.white, 7); add('glow', 0.25, PALETTE.green, 4);
          burst({ kind: 'dust', x: e.x, y: e.y - 0.4, z: e.z, n: 18, speed: 7 });
          sfx.ability('shockwave', e);
          if (Math.hypot(camera.position.x - e.x, camera.position.z - e.z) < 14) addTrauma(0.25);
          break;
        case 'slam':
          add('ground', 0.6, PALETTE.off, 10, { y: e.y + 0.08 }); add('star', 0.3, PALETTE.white, 3.5, { y: e.y + 0.6 });
          burst({ kind: 'debris', x: e.x, y: e.y + 0.2, z: e.z, n: 22, color: PALETTE.dark, speed: 9 });
          burst({ kind: 'dust', x: e.x, y: e.y + 0.1, z: e.z, n: 20, speed: 6 });
          sfx.ability('slamImpact', e);
          if (Math.hypot(camera.position.x - e.x, camera.position.z - e.z) < 16) { addTrauma(0.5); fxState.fovKick = 4; }
          break;
        case 'blink': {
          add('glow', 0.3, PALETTE.green, 2.2);
          const [x, y, z] = (e.msg ?? '').split(',').map(Number);
          if (isFinite(x)) { sprites.current.push({ kind: 'glow', x, y: y + 1, z, t: 0, life: 0.3, color: PALETTE.white, size: 2.4, rot: 0, grow: 1 }); burst({ kind: 'energy', x, y: y + 1, z, n: 12, color: PALETTE.green, speed: 4 }); }
          burst({ kind: 'energy', x: e.x, y: e.y, z: e.z, n: 12, color: PALETTE.green, speed: 4 });
          if (e.a === meta.you) fxState.fovKick = 6;
          sfx.ability('blink', e);
          break;
        }
        case 'tornado':
          for (let i = 0; i < 3; i++) add('ground', 0.9 + i * 0.1, i % 2 ? PALETTE.white : PALETTE.green, 5 + i, { y: e.y + 0.2 + i * 0.6, rot: i });
          burst({ kind: 'leaf', x: e.x, y: e.y + 0.5, z: e.z, n: 20, color: PALETTE.green, speed: 7 });
          sfx.ability('tornado', e);
          break;
        case 'uppercut':
          add('pillar', 0.35, PALETTE.white, 1.6, { y: e.y + 1 }); add('star', 0.2, PALETTE.green, 2);
          burst({ kind: 'spark', x: e.x, y: e.y, z: e.z, n: 10, color: PALETTE.green, speed: 9 });
          sfx.ability('uppercut', e);
          break;
        case 'grapple':
          add('glow', 0.35, PALETTE.green, 1.6); burst({ kind: 'debris', x: e.x, y: e.y, z: e.z, n: 6, color: PALETTE.off, speed: 4 });
          sfx.ability('grapple', e);
          break;
        case 'pad':
          add('ground', 0.45, PALETTE.green, 3, { y: e.y + 0.15 }); burst({ kind: 'energy', x: e.x, y: e.y + 0.3, z: e.z, n: 10, color: PALETTE.green, speed: 5 });
          sfx.pad(e);
          break;
        case 'pickup':
          add('ring', 0.4, PALETTE.green, 1.6, { y: e.y + 1 }); burst({ kind: 'energy', x: e.x, y: e.y + 1, z: e.z, n: 10, color: PALETTE.green, speed: 3 });
          if (e.a === meta.you) { hudBus.emit('toast', `Picked up ${e.msg}`); sfx.pickup(); }
          break;
        case 'parry': {
          add('hex', 0.4, PALETTE.white, 2.6); add('star', 0.22, PALETTE.green, 3.2); add('ring', 0.3, PALETTE.white, 2.4);
          burst({ kind: 'spark', x: e.x, y: e.y, z: e.z, n: 18, color: PALETTE.white, speed: 10 });
          if (e.a) fxState.hitstop.set(e.a, now + 170);
          if (e.v) { fxState.hitstop.set(e.v, now + 220); fxState.hitAnim.set(e.v, now); }
          sfx.parry(e);
          if (e.a === meta.you) { hudBus.emit('callout', { text: e.k === 'counter' ? 'COUNTER' : 'PARRY', big: true }); fxState.fovKick = 4; addTrauma(0.2); }
          if (e.v === meta.you) { hudBus.emit('callout', { text: 'PARRIED', bad: true }); addTrauma(0.3); }
          break;
        }
        case 'perfect':
          add('glow', 0.35, PALETTE.white, 2.4); add('ring', 0.3, PALETTE.green, 2);
          burst({ kind: 'energy', x: e.x, y: e.y, z: e.z, n: 12, color: PALETTE.green, speed: 4 });
          if (e.a === meta.you) { hudBus.emit('callout', { text: 'PERFECT DODGE' }); sfx.perfect(); fxState.fovKick = 5; fxState.slowmo = 0.25; }
          break;
        case 'smash': {
          const k = e.k ?? 'quake', near = Math.hypot(camera.position.x - e.x, camera.position.z - e.z) < 18;
          const yaw = att ? att.ryaw : 0, fx2 = -Math.sin(yaw), fz2 = -Math.cos(yaw);
          if (k === 'quake' || k === 'nova') {
            add('ground', 0.7, k === 'nova' ? PALETTE.green : PALETTE.off, k === 'nova' ? 13 : 15, { y: e.y + 0.1 }); add('ground', 0.5, PALETTE.white, 8, { y: e.y + 0.12 }); add('star', 0.35, PALETTE.white, 4.5, { y: e.y + 0.8 });
            burst({ kind: k === 'nova' ? 'energy' : 'debris', x: e.x, y: e.y + 0.3, z: e.z, n: 30, color: k === 'nova' ? PALETTE.green : PALETTE.dark, speed: 11 });
            burst({ kind: 'dust', x: e.x, y: e.y + 0.1, z: e.z, n: 24, speed: 8 });
          } else if (k === 'iaido' || k === 'pierce') {
            for (let i = 0; i < 6; i++) sprites.current.push({ kind: 'slash', x: e.x + fx2 * i * 1.6, y: e.y + 1.1, z: e.z + fz2 * i * 1.6, t: -i * 0.02, life: 0.35, color: i % 2 ? PALETTE.green : PALETTE.white, size: 2.6, rot: Math.PI / 2, grow: 1 });
            burst({ kind: 'spark', x: e.x, y: e.y + 1, z: e.z, n: 16, color: PALETTE.white, speed: 12, dirX: fx2, dirZ: fz2 });
          } else if (k === 'cyclone' || k === 'vortex' || k === 'flurry') {
            for (let i = 0; i < 3; i++) add('ground', 0.9 + i * 0.1, i % 2 ? PALETTE.white : PALETTE.green, (k === 'vortex' ? 12 : 6) - i * 1.5, { y: e.y + 0.3 + i * 0.5, rot: i });
            burst({ kind: 'leaf', x: e.x, y: e.y + 0.6, z: e.z, n: 22, color: PALETTE.green, speed: 8 });
          } else if (k === 'gust') {
            for (let i = 1; i < 6; i++) sprites.current.push({ kind: 'ring', x: e.x + fx2 * i * 1.6, y: e.y + 1, z: e.z + fz2 * i * 1.6, t: -i * 0.03, life: 0.4, color: PALETTE.green, size: 1.5 + i * 0.5, rot: 0, grow: 1 });
            burst({ kind: 'leaf', x: e.x, y: e.y + 1, z: e.z, n: 26, color: PALETTE.green, speed: 14, dirX: fx2, dirZ: fz2 });
          } else if (k === 'counter') {
            add('hex', 0.6, PALETTE.white, 2.8, { y: e.y + 1.1 });
          } else {
            add('pillar', 0.45, PALETTE.white, 2, { y: e.y + 1.5 }); add('star', 0.3, PALETTE.green, 3.4, { y: e.y + 1 }); add('slash', 0.3, PALETTE.white, 3.6, { y: e.y + 1, rot: 0.3 });
            burst({ kind: 'spark', x: e.x, y: e.y + 1, z: e.z, n: 18, color: PALETTE.green, speed: 10 });
          }
          sfx.smash(k, e);
          if (near) { addTrauma(k === 'quake' ? 0.6 : 0.35); fxState.fovKick = 6; }
          if (e.a === meta.you) hudBus.emit('callout', { text: 'HUSS SMASH', sub: e.w ? WEAPONS[e.w].smash.name : '', big: true });
          break;
        }
        case 'charge':
          if (e.k === 'full') { if (e.a === meta.you) { sfx.chargeFull(); hudBus.emit('callout', { text: 'FULL CHARGE' }); } add('ring', 0.3, PALETTE.white, 2.2, { y: e.y + 1 }); }
          else sfx.chargeStart(e);
          break;
        case 'rush':
          burst({ kind: 'dust', x: e.x, y: e.y + 0.1, z: e.z, n: 10, speed: 4 }); sfx.rush(e);
          if (e.a === meta.you) fxState.fovKick = 5;
          break;
        case 'breaker':
          add('ring', 0.45, PALETTE.white, 6); add('ground', 0.5, PALETTE.green, 7, { y: e.y - 0.9 }); burst({ kind: 'energy', x: e.x, y: e.y, z: e.z, n: 20, color: PALETTE.white, speed: 9 });
          sfx.breaker(e);
          if (e.a === meta.you) hudBus.emit('callout', { text: 'COMBO BREAKER', big: true });
          break;
        case 'emote': {
          const k = e.k ?? '';
          const confetti = (cols: string[], n: number) => { for (const c of cols) burst({ kind: 'energy', x: e.x, y: e.y + 2, z: e.z, n: Math.round(n / cols.length), color: c, speed: 6, size: 1.1 }); };
          if (k === 'cheer' || k === 'gg') confetti([PALETTE.green, PALETTE.white], 26);
          else if (k === 'crown') { confetti(['#FFD36E', PALETTE.white, PALETTE.green], 48); add('ring', 0.7, '#FFD36E', 4, { y: e.y + 0.1 }); add('glow', 0.6, '#FFE3A0', 4, { y: e.y + 1.4 }); if (e.a === meta.you) sfx.event(); }
          else if (k === 'huss') { add('ring', 0.45, PALETTE.green, 3.2, { y: e.y + 1.2 }); burst({ kind: 'spark', x: e.x, y: e.y + 1.6, z: e.z, n: 14, color: PALETTE.green, speed: 6 }); }
          else if (k === 'spin') add('ring', 0.4, PALETTE.white, 2.4, { y: e.y + 0.1 });
          else if (k === 'meditate') add('ring', 0.8, PALETTE.green, 2.8, { y: e.y + 0.1 });
          else burst({ kind: 'energy', x: e.x, y: e.y + 2, z: e.z, n: 6, color: PALETTE.green, speed: 2 });
          if (e.a === meta.you && k !== 'crown') sfx.pickup();
          break;
        }
        case 'orb':
          add('glow', 0.4, PALETTE.green, 2.4); burst({ kind: 'energy', x: e.x, y: e.y, z: e.z, n: 14, color: PALETTE.green, speed: 4 });
          if (e.a === meta.you) { sfx.orb(); hudBus.emit('toast', '+35 health'); }
          break;
        case 'respawn':
          add('pillar', 1.2, PALETTE.green, 3, { y: 8 }); add('ground', 0.8, PALETTE.white, 6, { y: 0.1 });
          sfx.respawn(e);
          if (e.a === meta.you) hudBus.emit('callout', { text: 'SECOND WIND', big: true });
          break;
        case 'supply':
          add('ground', 0.7, PALETTE.white, 9, { y: e.y + 0.05 }); burst({ kind: 'debris', x: e.x, y: e.y + 0.3, z: e.z, n: 20, color: PALETTE.dark, speed: 8 });
          sfx.ability('slamImpact', e);
          break;
        case 'event':
          if (e.k === 'demoEnd') { if (fxState.focus) fxState.focus.until = now + 500; break; }
          if (e.k === 'demo') { if (e.a) fxState.focus = { id: e.a, target: e.v, until: now + ((DEMOS[e.msg as DemoId]?.length ?? 2) + 20) * 1000 }; add('ring', 0.5, PALETTE.green, 2.5, { y: e.y + 1 }); sfx.beep(false); break; }
          if (e.k === 'yield') { hudBus.emit('callout', { text: 'MASTER YIELDS', big: true }); sfx.event(); add('pillar', 1, PALETTE.green, 2.6, { y: e.y + 2 }); break; }
          hudBus.emit('event', { k: e.k, msg: e.msg }); sfx.event();
          break;
        case 'elim':
          add('glow', 0.6, PALETTE.green, 4); add('ground', 0.8, PALETTE.white, 7, { y: e.y - 0.9 }); add('pillar', 0.9, PALETTE.green, 2.2, { y: e.y + 2 });
          burst({ kind: 'energy', x: e.x, y: e.y, z: e.z, n: 30, color: PALETTE.green, speed: 8 });
          hudBus.emit('feed', e);
          sfx.elim(e);
          if (e.a === meta.you && e.v !== meta.you) { hudBus.emit('hitmarker', { heavy: true, kill: true }); sfx.hitmarker(true); }
          if (e.v === meta.you) { addTrauma(0.6); fxState.slowmo = 1.2; hudBus.emit('elimBanner', { victim: true, name: e.a ? view.get(e.a)?.n ?? '' : '', msg: e.msg }); }
          else if (e.a === meta.you) { addTrauma(0.3); hudBus.emit('elimBanner', { victim: false, name: e.v ? view.get(e.v)?.n ?? '' : '' }); }
          break;
      }
    }
    if (sprites.current.length > MAX_SPRITES) sprites.current.splice(0, sprites.current.length - MAX_SPRITES);
    sprites.current = sprites.current.filter((f) => (f.t += dt) < f.life);
    for (let i = 0; i < MAX_SPRITES; i++) {
      const m = spriteMeshes.current[i];
      if (!m) continue;
      const f = sprites.current[i];
      if (!f || f.t < 0) { m.visible = false; continue; }
      const k = f.t / f.life;
      const ease = 1 - Math.pow(1 - k, 3);
      const mt = m.material as THREE.MeshBasicMaterial;
      if (mt.map !== TEX[f.kind]) { mt.map = TEX[f.kind]; mt.needsUpdate = true; }
      mt.color.set(f.color);
      mt.opacity = (1 - k * k) * (f.kind === 'ground' ? 0.8 : 1);
      m.visible = true;
      m.position.set(f.x, f.y, f.z);
      if (f.kind === 'ground') { m.rotation.set(-Math.PI / 2, 0, f.rot + f.t * 2); m.scale.setScalar(0.3 + ease * f.size); }
      else if (f.kind === 'pillar') { m.quaternion.copy(camera.quaternion); m.scale.set(f.size * (1 - k * 0.5), f.size * 4 * (0.4 + ease), 1); }
      else {
        m.quaternion.copy(camera.quaternion);
        m.rotateZ(f.rot);
        const grow = f.kind === 'slash' ? 0.75 + ease * 0.35 : f.kind === 'star' ? 0.5 + ease * 0.8 : 0.3 + ease;
        m.scale.setScalar(f.size * grow);
      }
    }

    // --- particles ---
    while (particleQueue.length) {
      const b = particleQueue.shift()!;
      const n = Math.round(b.n * pf);
      for (let i = 0; i < n; i++) {
        const sp = (b.speed ?? 4) * (0.4 + Math.random() * 0.8);
        const a = Math.random() * Math.PI * 2;
        let vx = Math.cos(a) * sp, vz = Math.sin(a) * sp;
        if (b.dirX || b.dirZ) { const l = Math.hypot(b.dirX!, b.dirZ!) || 1; vx = vx * 0.5 + (b.dirX! / l) * sp; vz = vz * 0.5 + (b.dirZ! / l) * sp; }
        const up = b.kind === 'dust' ? 0.6 + Math.random() : b.kind === 'debris' ? 3 + Math.random() * 5 : b.kind === 'leaf' ? 4 + Math.random() * 3 : (Math.random() - 0.3) * sp;
        const life = b.kind === 'dust' ? 0.5 + Math.random() * 0.4 : b.kind === 'debris' ? 0.9 + Math.random() * 0.5 : b.kind === 'leaf' ? 1.2 : 0.3 + Math.random() * 0.3;
        const s = (b.size ?? 1) * (b.kind === 'dust' ? 2.2 : b.kind === 'debris' ? 1.2 + Math.random() : b.kind === 'spark' ? 0.6 : 0.9);
        parts.current.push({ kind: b.kind, x: b.x, y: b.y, z: b.z, vx: b.kind === 'dust' ? vx * 0.5 : vx, vy: up, vz: b.kind === 'dust' ? vz * 0.5 : vz, t: 0, life, s, c: new THREE.Color(b.color ?? (b.kind === 'dust' ? PALETTE.off : PALETTE.white)), rx: Math.random() * 6, ry: Math.random() * 6 });
      }
    }
    if (parts.current.length > MAX_P) parts.current.splice(0, parts.current.length - MAX_P);
    const P = parts.current;
    let n = 0;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      p.t += dt;
      if (p.t >= p.life) { P.splice(i, 1); continue; }
      const g = p.kind === 'debris' ? 22 : p.kind === 'spark' ? 14 : p.kind === 'leaf' ? 3 : p.kind === 'dust' ? -0.8 : 0;
      const drag = p.kind === 'dust' ? 3 : p.kind === 'energy' ? 2.5 : p.kind === 'leaf' ? 1.5 : 0.6;
      p.vx -= p.vx * drag * dt; p.vz -= p.vz * drag * dt; p.vy -= g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.kind === 'debris' && p.y < 0.05 && p.vy < 0) { p.y = 0.05; p.vy *= -0.35; p.vx *= 0.6; p.vz *= 0.6; }
      p.rx += dt * 8; p.ry += dt * 6;
      const k = p.t / p.life;
      const sc = p.kind === 'dust' ? p.s * (0.5 + k) * (1 - k) : p.s * (1 - k * k);
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.rx, p.ry, 0);
      if (p.kind === 'spark') { dummy.lookAt(p.x + p.vx, p.y + p.vy, p.z + p.vz); dummy.scale.set(sc * 0.4, sc * 0.4, sc * 3); }
      else if (p.kind === 'leaf') dummy.scale.set(sc * 1.4, sc * 0.2, sc);
      else dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      inst.current.setMatrixAt(n, dummy.matrix);
      inst.current.setColorAt(n, p.c);
      n++;
    }
    inst.current.count = n;
    inst.current.instanceMatrix.needsUpdate = true;
    if (inst.current.instanceColor) inst.current.instanceColor.needsUpdate = true;
  }, -1);

  return (
    <group>
      {Array.from({ length: MAX_SPRITES }, (_, i) => (
        <mesh key={i} geometry={geo} material={spriteMats[i]} ref={(m) => { if (m) spriteMeshes.current[i] = m; }} visible={false} renderOrder={5} />
      ))}
      <instancedMesh ref={inst} args={[pgeo, pmat, MAX_P]} frustumCulled={false} />
      <Pollen />
      <DamageNumbers />
    </group>
  );
}

/** Ambient drifting motes near the camera (atmosphere). */
function Pollen() {
  const ref = useRef<THREE.Points>(null!);
  const N = 260;
  const { geo, base } = useMemo(() => {
    const base = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { base[i * 3] = (Math.random() - 0.5) * 60; base[i * 3 + 1] = Math.random() * 14; base[i * 3 + 2] = (Math.random() - 0.5) * 60; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    return { geo: g, base };
  }, []);
  const mat = useMemo(() => new THREE.PointsMaterial({ size: 0.12, map: fxTextures.glow, transparent: true, depthWrite: false, color: PALETTE.white, opacity: 0.8 }), []);
  useFrame(({ camera, clock }) => {
    const arr = geo.attributes.position.array as Float32Array;
    const t = clock.elapsedTime;
    for (let i = 0; i < N; i++) {
      const bx = base[i * 3] + Math.sin(t * 0.3 + i) * 1.5, by = base[i * 3 + 1] + Math.sin(t * 0.5 + i * 1.7) * 0.6, bz = base[i * 3 + 2] + Math.cos(t * 0.25 + i) * 1.5;
      arr[i * 3] = camera.position.x + (((bx - camera.position.x) % 60) + 90) % 60 - 30;
      arr[i * 3 + 1] = by + Math.max(0, camera.position.y - 8);
      arr[i * 3 + 2] = camera.position.z + (((bz - camera.position.z) % 60) + 90) % 60 - 30;
    }
    geo.attributes.position.needsUpdate = true;
  });
  return <points ref={ref} geometry={geo} material={mat} frustumCulled={false} />;
}
