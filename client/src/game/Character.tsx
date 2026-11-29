import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { Cosmetics } from '../../../shared/types';
import { WEAPONS, type AttackDef, type WeaponId } from '../../../shared/constants';
import { PALETTE, fxTextures, toon } from './materials';
import { weaponTip, clip, createCharacter, createGhost, createWeapon, type CharacterInstance } from './assets';
import { applySkin, animateRegalia, bubbleTexture, buildRegalia, SKIN_AURA, skinTime } from './skins';
import { EMOTES, type EmoteId, type SkinId } from '../../../shared/cosmetics';
import { fxState, burst } from './fxState';
import { sfx } from './audio';
import { latest } from '../net';
import { Q, settings, type Quality } from './settings';
import type { RenderPlayer } from './interp';

// ---------- animation tables ----------
const S1 = '1H_Melee_Attack_Slice_Horizontal', S1D = '1H_Melee_Attack_Slice_Diagonal', C1 = '1H_Melee_Attack_Chop', T1 = '1H_Melee_Attack_Stab';
const S2 = '2H_Melee_Attack_Slice', C2 = '2H_Melee_Attack_Chop', SP2 = '2H_Melee_Attack_Spin', SPN = '2H_Melee_Attack_Spinning', T2 = '2H_Melee_Attack_Stab';
const DS = 'Dualwield_Melee_Attack_Slice', DC = 'Dualwield_Melee_Attack_Chop', DT = 'Dualwield_Melee_Attack_Stab';
const PA = 'Unarmed_Melee_Attack_Punch_A', PB = 'Unarmed_Melee_Attack_Punch_B', KK = 'Unarmed_Melee_Attack_Kick';
const ATK: Record<WeaponId, { light: string[]; heavy: string; air: string }> = {
  fists: { light: [PA, PB, KK], heavy: KK, air: C1 },
  katana: { light: [S1, S1D, C1, SP2], heavy: T1, air: C1 },
  dual: { light: [DS, DC, DS, DT, SP2], heavy: SPN, air: DC },
  hammer: { light: [S2, C2], heavy: C2, air: C2 },
  staff: { light: [T2, S2, SP2], heavy: 'Spellcast_Shoot', air: C2 },
  axe: { light: [S2, S2, C2], heavy: SP2, air: C2 },
  greatsword: { light: [S2, S2, SP2], heavy: C2, air: C2 },
  spear: { light: [T2, T2, T1], heavy: T1, air: C2 },
  scythe: { light: [S2, SP2, S2], heavy: SPN, air: C2 },
  gauntlets: { light: [PA, PB, PA, KK], heavy: KK, air: C1 },
  rapier: { light: [T1, T1, T1, S1D], heavy: T1, air: C1 },
  mace: { light: [C1, S1D, C1], heavy: C2, air: C1 },
  odachi: { light: [S2, S2, SP2], heavy: T2, air: C2 },
  fans: { light: [DS, DC, SP2], heavy: 'Spellcast_Shoot', air: DC },
  kusarigama: { light: [S1, S1D, 'Throw'], heavy: 'Throw', air: C1 },
  tonfa: { light: [DT, DS, DC], heavy: KK, air: DC },
  raylaser: { light: ['Spellcast_Shoot', 'Spellcast_Shoot', 'Spellcast_Shoot'], heavy: 'Spellcast_Shoot', air: 'Spellcast_Shoot' },
  plasma: { light: [S1, S1D, C1, SP2], heavy: SP2, air: C1 },
  raillance: { light: [T2, T2, T1], heavy: 'Spellcast_Shoot', air: C2 },
};
const SMASH_CLIP: Record<string, [string, number, boolean]> = {
  burst: [S1D, 0.5, false], iaido: [S1, 0.45, false], cyclone: [SPN, 0.9, true], quake: [C2, 0.6, false], nova: ['Spellcast_Raise', 0.55, false],
  cleave: [SP2, 0.6, false], pierce: [T2, 0.55, false], vortex: [SPN, 0.9, true], rising: [S1D, 0.5, false], flurry: [T1, 0.16, true],
  gust: ['Spellcast_Shoot', 0.55, false], chain: ['Throw', 0.55, false], counter: ['Blocking', 0.6, true],
  overload: ['Spellcast_Shoot', 1.2, true], crescent: [SP2, 0.55, false], railgun: ['Spellcast_Shoot', 0.6, false],
};
const ABILITY_CLIP: Record<string, [string, number]> = {
  shockwave: ['Spellcast_Raise', 0.55], blink: ['Dodge_Forward', 0.3], slam: ['Jump_Start', 0.35], grapple: ['Throw', 0.45], uppercut: [S1D, 0.4],
};
const isTwoHanded = (w: WeaponId) => WEAPONS[w].grip === '2h';
const TRAIL: Record<WeaponId, { color: string; base: number } | null> = {
  fists: null, katana: { color: PALETTE.white, base: 0.25 }, dual: { color: PALETTE.green, base: 0.1 },
  hammer: { color: PALETTE.off, base: 0.72 }, staff: { color: PALETTE.green, base: 0.8 }, axe: { color: PALETTE.white, base: 0.62 },
  greatsword: { color: PALETTE.white, base: 0.3 }, spear: { color: PALETTE.green, base: 0.82 }, scythe: { color: PALETTE.green, base: 0.6 },
  gauntlets: { color: PALETTE.green, base: 0.1 }, rapier: { color: PALETTE.white, base: 0.45 }, mace: { color: PALETTE.off, base: 0.7 },
  odachi: { color: PALETTE.white, base: 0.22 }, fans: { color: PALETTE.green, base: 0.3 }, kusarigama: { color: PALETTE.dark, base: 0.3 }, tonfa: { color: PALETTE.off, base: 0.3 },
  raylaser: null, plasma: { color: PALETTE.green, base: 0.2 }, raillance: { color: PALETTE.white, base: 0.75 },
};
const WHOOSH: Record<WeaponId, number> = { fists: 0.1, dual: 0.15, katana: 0.3, staff: 0.5, axe: 0.8, hammer: 0.95, greatsword: 0.9, spear: 0.35, scythe: 0.7, gauntlets: 0.12, rapier: 0.2, mace: 0.6, odachi: 0.55, fans: 0.4, kusarigama: 0.35, tonfa: 0.2, raylaser: 0.05, plasma: 0.35, raillance: 0.4 };
const total = (d: AttackDef) => d.windup + d.active + d.recovery;

function attackClip(p: RenderPlayer, w: WeaponId): [string, number, boolean] {
  const t = ATK[w];
  if (p.an === 'heavy') return [t.heavy, total(WEAPONS[w].heavy), false];
  if (p.an === 'air') return [t.air, total(WEAPONS[w].air), false];
  if (p.an === 'tornado') return [SPN, 1.25, true];
  if (p.an === 'rush') { const g = WEAPONS[w].grip; return [g === '2h' ? T2 : g === 'dual' ? DT : g === 'none' ? PA : T1, 0.57, false]; }
  if (p.an.startsWith('smash_')) return SMASH_CLIP[p.an.slice(6)] ?? [C2, 0.6, false];
  const i = Number(p.an.replace('light', '')) || 0;
  return [t.light[i % t.light.length], total(WEAPONS[w].light[Math.min(i, WEAPONS[w].light.length - 1)]), false];
}

// ---------- weapon trail ribbon ----------
const TRAIL_N = 16;
class Trail {
  mesh: THREE.Mesh;
  pos = new Float32Array(TRAIL_N * 2 * 3);
  alpha = new Float32Array(TRAIL_N * 2);
  life = 0;
  init = false;
  constructor(color: string, width: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    const idx: number[] = [];
    for (let i = 0; i < TRAIL_N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    const m = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uW: { value: width } },
      vertexShader: 'attribute float alpha; varying float vA; varying float vEdge; void main(){ vA = alpha; vEdge = float(gl_VertexID % 2); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 uColor; varying float vA; varying float vEdge; void main(){ float core = smoothstep(0.0, 1.0, vEdge); gl_FragColor = vec4(mix(uColor, vec3(1.0), core*0.6), vA * (0.25 + 0.75*core)); }',
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
  }
  update(a: THREE.Vector3, b: THREE.Vector3, active: boolean, dt: number) {
    this.life = active ? 1 : Math.max(0, this.life - dt * 6);
    if (!this.init || (!active && this.life <= 0)) {
      for (let i = 0; i < TRAIL_N; i++) { a.toArray(this.pos, i * 6); b.toArray(this.pos, i * 6 + 3); }
      this.init = true;
    }
    this.pos.copyWithin(6, 0, (TRAIL_N - 1) * 6);
    a.toArray(this.pos, 0); b.toArray(this.pos, 3);
    for (let i = 0; i < TRAIL_N; i++) { const f = (1 - i / (TRAIL_N - 1)) * this.life; this.alpha[i * 2] = f * 0.15; this.alpha[i * 2 + 1] = f * 0.85; }
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.alpha.needsUpdate = true;
    this.mesh.visible = this.life > 0.01;
  }
  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}

function useQuality(): Quality {
  const [q, setQ] = useState(settings.get().quality);
  useEffect(() => settings.sub((s) => setQ(s.quality)), []);
  return q;
}

// head accessories selected by the "hair" cosmetic (0 = signature headwear)
function headAccessory(style: number, accent: string) {
  const g = new THREE.Group();
  if (style === 2) { const band = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.07, 8, 28), toon(PALETTE.green)); band.rotation.x = Math.PI / 2; band.position.y = 0.55; g.add(band); }
  if (style === 3) { for (let i = 0; i < 5; i++) { const s = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.42 - Math.abs(i - 2) * 0.08, 6), toon(PALETTE.green)); s.position.set(0, 1.05, -0.3 + i * 0.15); s.rotation.x = (i - 2) * 0.25; g.add(s); } }
  if (style === 4) { const l = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 6, 24), toon(accent, { emissive: PALETTE.green, ei: 0.5 })); l.rotation.x = Math.PI / 2; l.position.y = 1.25; g.add(l); }
  return g;
}

interface Props { cos: Cosmetics; weapon: WeaponId; rarity?: number; variant?: number; get: () => RenderPlayer | undefined; isYou: boolean; showTag: boolean; preview?: boolean }

/** Rigged, animated fighter: blended authored clips, synced to server attack timings. */
export function Character({ cos, weapon, rarity = 0, variant = 0, get, isYou, showTag, preview }: Props) {
  const { scene } = useThree();
  const quality = useQuality();
  const qf = Q(quality);
  const skin = (cos.skin ?? 'none') as SkinId;
  const inst = useMemo<CharacterInstance>(() => { const i = createCharacter(cos, qf.outline); applySkin(i, skin); return i; }, [cos.character, cos.primary, cos.accent, qf.outline, skin]); // eslint-disable-line react-hooks/exhaustive-deps
  const regalia = useMemo(() => (skin === 'creator' ? buildRegalia() : null), [skin]);
  useEffect(() => { if (!regalia) return; inst.root.add(regalia); return () => { regalia.removeFromParent(); }; }, [inst, regalia]);
  const bubble = useRef<THREE.Sprite>(null!);
  const lean = useRef<THREE.Group>(null!);
  const root = useRef<THREE.Group>(null!);
  const blob = useRef<THREE.Mesh>(null!);
  const chargeRing = useRef<THREE.Mesh>(null!);
  const hpBar = useRef<THREE.Mesh>(null!);
  const tag = useRef<THREE.Group>(null!);
  const anchors = useRef<{ a: THREE.Object3D; b: THREE.Object3D; trail: Trail }[]>([]);
  const st = useRef({
    cur: '', action: null as THREE.AnimationAction | null, key: '', lastAt: 0, start: performance.now(),
    lx: 0, lz: 0, ly: 0, speed: 0, yawV: 0, lyaw: 0, wasAir: false, airStart: 0, landAt: -9, flipAt: -9, hitN: 0, groundY: 0,
    lastSt: '', deadAt: 0, ghosts: [] as { root: THREE.Group; bones: THREE.Bone[]; mat: THREE.MeshBasicMaterial; t: number }[], ghostT: 0, dustT: 0,
    hitSeen: 0, blockSeen: 0, previewCheer: 0, whooshAt: 0, stepPh: 0, trailT: 0, tumble: 0,
    emoId: '' as string, emoStart: 0, emoFxT: 0, auraT: 0, bubbleKey: '',
  });

  // headwear / accessories
  useEffect(() => {
    let head: THREE.Object3D | null = null;
    inst.model.traverse((o) => { if (o.name === 'head') head = o; if (/_Hat$|_Helmet$/.test(o.name)) o.visible = cos.hair === 0; });
    if (!head) return;
    const acc = headAccessory(cos.hair, cos.accent);
    (head as THREE.Object3D).add(acc);
    return () => { acc.removeFromParent(); };
  }, [inst, cos.hair, cos.accent]);

  // weapons + trails
  useEffect(() => {
    const [main, off] = createWeapon(weapon, rarity, variant);
    const made: THREE.Object3D[] = [];
    const list: typeof anchors.current = [];
    const tr = TRAIL[weapon];
    const addTo = (hand: THREE.Object3D, obj: THREE.Object3D | null) => {
      if (!obj) return;
      // same chunky world size on every rig (the hand bone inherits the model's height-normalising scale)
      obj.scale.multiplyScalar(1.05 / inst.model.scale.x);
      hand.add(obj); made.push(obj);
      if (!tr || preview) return;
      const tip = weaponTip(weapon);
      const a = new THREE.Object3D(); a.position.y = tip * tr.base;
      const b = new THREE.Object3D(); b.position.y = tip;
      obj.add(a, b);
      const trail = new Trail(tr.color, 1);
      scene.add(trail.mesh);
      list.push({ a, b, trail });
    };
    addTo(inst.handR, main);
    addTo(inst.handL, off);
    anchors.current = list;
    return () => { made.forEach((m) => m.removeFromParent()); list.forEach((l) => { scene.remove(l.trail.mesh); l.trail.dispose(); }); anchors.current = []; };
  }, [inst, weapon, rarity, variant, scene, preview]);

  useEffect(() => () => { inst.mixer.stopAllAction(); st.current.ghosts.forEach((g) => scene.remove(g.root)); }, [inst, scene]);

  const play = (name: string, o: { loop?: boolean; ts?: number; fade?: number; restart?: boolean; at?: number } = {}) => {
    const s = st.current;
    const c = clip(name);
    if (!c) return;
    if (s.cur === name && !o.restart) { if (s.action) s.action.timeScale = o.ts ?? 1; return; }
    const next = inst.mixer.clipAction(c);
    next.reset();
    next.setLoop(o.loop === false ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = true;
    next.timeScale = o.ts ?? 1;
    if (o.at) next.time = o.at;
    const fade = o.fade ?? 0.15;
    if (s.action && s.action !== next) { next.crossFadeFrom(s.action, fade, true); }
    else next.fadeIn(fade);
    next.play();
    s.action = next; s.cur = name;
  };

  const tmpA = useMemo(() => new THREE.Vector3(), []), tmpB = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, rawDt) => {
    const p = get();
    if (!p || !root.current) return;
    const s = st.current;
    const now = performance.now();
    const dt = Math.min(rawDt, 0.05);
    root.current.position.set(p.rx, p.ry, p.rz);
    root.current.rotation.y = p.ryaw;

    // smoothed planar speed + turn rate (for lean)
    const inst2 = Math.hypot(p.rx - s.lx, p.rz - s.lz) / Math.max(dt, 1e-3);
    s.speed += (Math.min(inst2, 30) - s.speed) * Math.min(1, dt * 10);
    let dyaw = p.ryaw - s.lyaw; while (dyaw > Math.PI) dyaw -= Math.PI * 2; while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    s.yawV += (dyaw / Math.max(dt, 1e-3) - s.yawV) * Math.min(1, dt * 8);
    s.lx = p.rx; s.lz = p.rz; s.lyaw = p.ryaw;

    // new server animation key? (attack / ability / movement trick)
    if (p.an !== s.key || p.at + 0.02 < s.lastAt) { s.key = p.an; s.start = now; if (p.an === 'flip' || p.an === 'walljump') s.flipAt = now; if (p.an === 'land') s.landAt = now; }
    s.lastAt = p.at;
    const t = (now - s.start) / 1000;
    const snap = latest();
    const won = snap?.phase === 'ended' && p.st !== 'dead' && snap.alive <= 1;

    // hit / block reactions from fx
    const hitT = fxState.hitAnim.get(p.id) ?? 0;
    const blkT = fxState.blockAnim.get(p.id) ?? 0;
    const hitstop = (fxState.hitstop.get(p.id) ?? 0) > now;
    inst.mixer.timeScale = hitstop ? 0.04 : fxState.slowmo > 0 ? 0.4 : 1;

    // ---- pick animation ----
    const air = p.st === 'air' || (p.st === 'attack' && p.an === 'air');
    if (p.em !== s.emoId) { s.emoId = p.em ?? ''; s.emoStart = now; }
    const emo = p.em && p.st !== 'dead' && p.st !== 'attack' ? (p.em as EmoteId) : null;
    const et = (now - s.emoStart) / 1000;
    if (emo) {
      switch (emo) {
        case 'wave': play('Spellcast_Shoot', { ts: 0.9, fade: 0.2 }); break;
        case 'cheer': play('Cheer', { fade: 0.2 }); break;
        case 'gg': play('Unarmed_Idle', { fade: 0.2 }); break;
        case 'huss': play('Spellcast_Raise', { loop: false, ts: 1.1, fade: 0.12 }); break;
        case 'bow': play('Unarmed_Idle', { fade: 0.25 }); break;
        case 'flex': play('Blocking', { fade: 0.15 }); break;
        case 'spin': play('Unarmed_Idle', { fade: 0.1 }); break;
        case 'dance': play(Math.floor(et / 1.4) % 2 ? 'Cheer' : 'Running_B', { ts: 0.85, fade: 0.25 }); break;
        case 'nap': play('Death_B', { loop: false, ts: 0.6, fade: 0.35 }); break;
        case 'meditate': play('Unarmed_Idle', { ts: 0.5, fade: 0.4 }); break;
        case 'crown': play(et < 1.1 ? 'Spellcast_Raise' : 'Cheer', { loop: et >= 1.1, fade: 0.2 }); break;
      }
    } else if (preview) {
      if (s.previewCheer === 0) s.previewCheer = now;
      if ((now - s.previewCheer) / 1000 < 2.2 && s.cur !== 'Cheer') play('Cheer', { loop: false, fade: 0.3 });
      else if ((now - s.previewCheer) / 1000 >= 2.2) play(isTwoHanded(weapon) ? '2H_Melee_Idle' : 'Idle', { fade: 0.4 });
    } else if (won) {
      play('Cheer', { fade: 0.3 });
    } else if (p.st === 'dead') {
      if (s.lastSt !== 'dead') { s.deadAt = now; play('Death_A', { loop: false, fade: 0.1 }); burst({ kind: 'energy', x: p.rx, y: p.ry + 1, z: p.rz, n: 26, color: PALETTE.green, speed: 6 }); }
    } else if (p.st === 'charge') {
      play(isTwoHanded(weapon) ? '2H_Melee_Idle' : 'Blocking', { fade: 0.12, ts: 0.6 });
    } else if (p.st === 'block' && p.an === 'brace') {
      play('Blocking', { fade: 0.06 });
    } else if (p.st === 'attack') {
      const [name, dur, loop] = attackClip(p, weapon);
      const c = clip(name);
      const ts = c ? THREE.MathUtils.clamp(c.duration / dur, 0.7, 3.2) : 1;
      if (s.cur !== name || t < 0.03) play(name, { loop, ts, fade: 0.06, restart: t < 0.03 && s.cur === name && s.action?.time !== 0 });
      if (!preview && s.whooshAt !== s.start) {
        s.whooshAt = s.start;
        const def = p.an === 'heavy' ? WEAPONS[weapon].heavy : p.an === 'air' ? WEAPONS[weapon].air : p.an === 'rush' || p.an.startsWith('smash') ? { windup: 0.07 } : WEAPONS[weapon].light[0];
        const pos = { x: p.rx, y: p.ry, z: p.rz };
        window.setTimeout(() => sfx.whoosh(Math.min(1, WHOOSH[weapon] + (p.an === 'heavy' || p.an.startsWith('smash') ? 0.3 : 0)), pos), def.windup * 700);
      }
    } else if (hitT && now - hitT < 280 && p.st === 'stun') {
      if (s.hitN !== hitT) { s.hitN = hitT; play(Math.random() < 0.5 ? 'Hit_A' : 'Hit_B', { loop: false, ts: 1.5, fade: 0.05, restart: true }); }
    } else if (ABILITY_CLIP[p.an] && t < ABILITY_CLIP[p.an][1]) {
      play(ABILITY_CLIP[p.an][0], { loop: false, ts: 1.6, fade: 0.08 });
    } else if (p.st === 'dash') {
      play('Dodge_Forward', { loop: false, ts: 1.8, fade: 0.06 });
    } else if (p.st === 'slide') {
      play('Dodge_Forward', { loop: false, ts: 0.35, fade: 0.1, at: 0.25 });
    } else if (p.st === 'block') {
      if (blkT && now - blkT < 200 && s.blockSeen !== blkT) { s.blockSeen = blkT; play('Block_Hit', { loop: false, ts: 1.6, fade: 0.04, restart: true }); }
      else if (s.cur !== 'Block_Hit' || (s.action && s.action.time >= s.action.getClip().duration * 0.9)) play('Blocking', { fade: 0.1 });
    } else if (p.st === 'stun') {
      if (s.cur !== 'Hit_A' && s.cur !== 'Hit_B') play('Hit_A', { loop: false, ts: 1.4, fade: 0.06 });
    } else if (air) {
      if (!s.wasAir) { s.airStart = now; play('Jump_Start', { loop: false, ts: 1.7, fade: 0.06 }); if (p.ry > s.groundY - 0.05) sfx.jump({ x: p.rx, y: p.ry, z: p.rz }); }
      else if ((now - s.airStart) / 1000 > 0.22) play('Jump_Idle', { fade: 0.2 });
    } else if (now - s.landAt < 220 && s.speed < 4) {
      play('Jump_Land', { loop: false, ts: 1.8, fade: 0.05 });
    } else if (s.speed > 1.2) {
      if (s.speed > 7.5) play('Running_A', { ts: THREE.MathUtils.clamp(s.speed / 8.5, 0.8, 1.45), fade: 0.18 });
      else if (s.speed > 3.2) play('Running_B', { ts: THREE.MathUtils.clamp(s.speed / 6.5, 0.7, 1.3), fade: 0.18 });
      else play('Walking_A', { ts: THREE.MathUtils.clamp(s.speed / 2.6, 0.6, 1.4), fade: 0.2 });
    } else {
      play(weapon === 'fists' ? 'Idle' : isTwoHanded(weapon) ? '2H_Melee_Idle' : 'Idle', { fade: 0.25 });
    }

    // landing dust
    if (s.wasAir && !air && p.st !== 'dead' && !preview) {
      const airTime = (now - s.airStart) / 1000;
      burst({ kind: 'dust', x: p.rx, y: p.ry + 0.05, z: p.rz, n: Math.round(6 + Math.min(airTime, 1.5) * 12), speed: 2 + Math.min(airTime, 1.5) * 2 });
      sfx.land(airTime * 6, { x: p.rx, y: p.ry, z: p.rz });
      if (now - s.airStart > 600) s.landAt = now;
    }
    if (!air) s.groundY = p.ry;
    if (!preview) {
      const pos = { x: p.rx, y: p.ry, z: p.rz };
      if (p.st === 'dash' && s.lastSt !== 'dash') sfx.dash(pos);
      if (p.st === 'slide' && s.lastSt !== 'slide') sfx.land(2, pos);
      if (p.an === 'flip' && t < 0.03) sfx.jump(pos);
      if (p.st === 'run' && !air && s.speed > 1.5) {
        s.stepPh += dt * s.speed * 0.55;
        if (s.stepPh >= 1) { s.stepPh -= 1; sfx.step(pos, Math.random() < 0.5); if (s.speed > 8.5 && Math.random() < 0.35) burst({ kind: 'dust', x: p.rx, y: p.ry + 0.05, z: p.rz, n: 2, speed: 0.8, size: 0.6 }); }
      }
    }
    s.wasAir = air;
    s.lastSt = p.st;

    inst.mixer.update(dt);

    // ---- procedural layer: lean, flips, slide crouch ----
    const L = lean.current;
    const run = Math.min(1, s.speed / 10);
    let px = p.st === 'run' || p.st === 'idle' ? -0.08 * run : 0;
    let pz = THREE.MathUtils.clamp(-s.yawV * 0.06 * run, -0.35, 0.35);
    let py = 0, ry = 0;
    if (p.st === 'slide') { px = 0.35; py = -0.42; }
    if (p.st === 'charge') {
      // wind-up: crouch, tremble, and gather energy
      py = -0.16 * (p.ch ?? 0); px = 0.12;
      L.position.x = (Math.random() - 0.5) * 0.04 * (p.ch ?? 0);
      s.trailT -= dt;
      if (s.trailT <= 0 && !preview) { s.trailT = 0.05; const a = Math.random() * 6.28; burst({ kind: 'energy', x: p.rx + Math.cos(a) * 0.9, y: p.ry + 0.4 + Math.random() * 1.4, z: p.rz + Math.sin(a) * 0.9, n: 1, color: (p.ch ?? 0) >= 1 ? PALETTE.white : PALETTE.green, speed: 1.2, size: 0.8 }); }
    } else L.position.x = 0;
    if (p.st === 'dash') px = -0.25;
    if (p.st === 'stun' && s.speed > 8) {
      s.tumble += dt * Math.min(14, s.speed * 0.6);
      px = 0.4 + Math.sin(s.tumble) * 0.25;
      s.trailT -= dt;
      if (s.trailT <= 0 && !preview) { s.trailT = 0.035; burst({ kind: 'dust', x: p.rx, y: p.ry + 0.6, z: p.rz, n: 2, speed: 0.6, size: 0.8 }); }
    } else s.tumble = 0;
    if (emo) {
      switch (emo) {
        case 'bow': px = -0.5 * Math.sin(Math.min(1, et / 1.8) * Math.PI); break;
        case 'gg': px = -Math.abs(Math.sin(et * 5)) * 0.14; break;
        case 'wave': pz = Math.sin(et * 7) * 0.1; break;
        case 'spin': ry = Math.max(0, 14 * et - 3.2 * et * et); break;
        case 'dance': py = Math.abs(Math.sin(et * 6)) * 0.16; pz = Math.sin(et * 3) * 0.2; ry = Math.sin(et * 1.5) * 0.7; break;
        case 'flex': py = Math.sin(et * 10) * 0.025; break;
        case 'meditate': py = Math.min(0.6, et * 0.5) + Math.sin(et * 1.6) * 0.08; ry = et * 0.4; break;
        case 'huss': px = et < 0.3 ? 0.18 : -0.14; break;
        case 'crown': py = et > 1.1 ? Math.min(0.45, (et - 1.1) * 0.7) : 0; break;
      }
      // continuous emote particles
      s.emoFxT -= dt;
      if (s.emoFxT <= 0 && !preview) {
        const pos = { x: p.rx, y: p.ry, z: p.rz };
        if (emo === 'dance') { s.emoFxT = 0.4; burst({ kind: 'energy', ...pos, y: p.ry + 2.1, n: 2, color: Math.random() < 0.5 ? PALETTE.green : PALETTE.white, speed: 2, size: 1.2 }); }
        else if (emo === 'spin') { s.emoFxT = 0.06; burst({ kind: 'dust', ...pos, y: p.ry + 0.1, n: 3, speed: 3 }); }
        else if (emo === 'meditate') { s.emoFxT = 0.08; const a = et * 5; burst({ kind: 'energy', x: p.rx + Math.cos(a) * 0.9, y: p.ry + 0.3 + py, z: p.rz + Math.sin(a) * 0.9, n: 1, color: PALETTE.green, speed: 0.6, size: 1.1 }); }
        else if (emo === 'flex') { s.emoFxT = 0.2; burst({ kind: 'spark', ...pos, y: p.ry + 1.3, n: 2, color: PALETTE.white, speed: 3 }); }
        else s.emoFxT = 0.5;
      }
    }
    const ft = (now - s.flipAt) / 1000;
    if (ft < 0.45 && air) { if (p.an === 'flip') px = -(ft / 0.45) * Math.PI * 2; else ry = (ft / 0.45) * Math.PI * 2; }
    if (p.st === 'dead' && now - s.deadAt > 2600) { const k = Math.min(1, (now - s.deadAt - 2600) / 500); L.scale.setScalar(1 - k * 0.999); } else L.scale.setScalar(1);
    L.rotation.x += (px - L.rotation.x) * Math.min(1, dt * (ft < 0.45 ? 60 : 12));
    L.rotation.z += (pz - L.rotation.z) * Math.min(1, dt * 10);
    L.rotation.y = ry;
    L.position.y += (py - L.position.y) * Math.min(1, dt * 16);

    // hit flash
    const fl = Math.max(0, ((fxState.flash.get(p.id) ?? 0) - now) / 90);
    for (const m of inst.materials) if (m.userData.flash) m.userData.flash.value = Math.min(0.85, fl);

    // weapon trails
    const swinging = p.st === 'attack' || (ABILITY_CLIP[p.an] && t < 0.4 && p.an === 'uppercut');
    for (const an of anchors.current) {
      an.a.getWorldPosition(tmpA); an.b.getWorldPosition(tmpB);
      an.trail.update(tmpA, tmpB, !!swinging && !hitstop, dt);
    }

    // dash afterimages
    if (!preview && Q(settings.get().quality).afterimages && (p.st === 'dash' || (p.an === 'blink' && t < 0.08))) {
      s.ghostT -= dt;
      if (s.ghostT <= 0) {
        s.ghostT = 0.045;
        let g = s.ghosts.find((x) => x.t <= 0);
        if (!g && s.ghosts.length < 4) { const ng = createGhost(cos); scene.add(ng.root); g = { ...ng, t: 0 }; s.ghosts.push(g); }
        if (g) {
          g.t = 0.3;
          root.current.updateWorldMatrix(true, true);
          g.root.position.copy(root.current.position); g.root.rotation.copy(root.current.rotation);
          g.root.children[0].position.copy(L.position); g.root.children[0].rotation.set(L.rotation.x, Math.PI + L.rotation.y, L.rotation.z);
          for (let i = 0; i < g.bones.length && i < inst.bones.length; i++) { g.bones[i].position.copy(inst.bones[i].position); g.bones[i].quaternion.copy(inst.bones[i].quaternion); g.bones[i].scale.copy(inst.bones[i].scale); }
          g.root.visible = true;
        }
        if (s.dustT <= 0) { burst({ kind: 'dust', x: p.rx, y: s.groundY + 0.1, z: p.rz, n: 5, speed: 1.5 }); s.dustT = 0.1; }
      }
    }
    s.dustT -= dt;
    if (p.st === 'slide' && s.dustT <= 0) { burst({ kind: 'dust', x: p.rx, y: p.ry + 0.05, z: p.rz, n: 3, speed: 1.2 }); s.dustT = 0.06; }
    for (const g of s.ghosts) { if (g.t > 0) { g.t -= dt; g.mat.opacity = Math.max(0, g.t / 0.3) * 0.42; g.root.visible = g.t > 0; } }

    if (chargeRing.current) {
      const c = p.st === 'charge' ? (p.ch ?? 0) : 0;
      chargeRing.current.visible = c > 0.01;
      chargeRing.current.position.y = s.groundY - p.ry + 0.05;
      chargeRing.current.scale.setScalar(2.2 - c * 1.4);
      ((chargeRing.current.material as THREE.MeshBasicMaterial).color).set(c >= 1 ? PALETTE.white : PALETTE.green);
      (chargeRing.current.material as THREE.MeshBasicMaterial).opacity = 0.25 + c * 0.6;
    }
    if (!preview && (rarity >= 3 || variant >= 3) && p.st !== 'dead' && Math.random() < dt * 9) {
      inst.handR.getWorldPosition(tmpA);
      burst({ kind: 'energy', x: tmpA.x, y: tmpA.y + 0.3, z: tmpA.z, n: 1, color: variant >= 3 ? PALETTE.green : PALETTE.white, speed: 0.8, size: 0.7 });
    }
    // skin aura + Founder regalia
    skinTime.value = (now / 1000) % 3600;
    if (regalia) { animateRegalia(regalia, now / 1000); regalia.visible = p.st !== 'dead'; }
    const aura = SKIN_AURA[skin];
    if (aura && p.st !== 'dead' && qf.particles > 0 && !preview) {
      const camD = (_.camera as THREE.Camera).position.distanceTo(root.current.position);
      const rate = (s.speed > 1.5 ? aura.moving : aura.idle) * (preview ? 0.6 : 1) * qf.particles;
      s.auraT -= dt * rate;
      if (camD < 32 && s.auraT <= 0) {
        s.auraT = 1;
        const a = Math.random() * Math.PI * 2, r = 0.25 + Math.random() * 0.3;
        burst({ kind: aura.kind, x: p.rx + Math.cos(a) * r, y: p.ry + (aura.feet ? 0.08 : 0.25 + Math.random() * 1.5), z: p.rz + Math.sin(a) * r, n: 1, color: aura.colors[Math.floor(Math.random() * aura.colors.length)], speed: aura.speed, size: aura.size });
      }
    }
    if (bubble.current) {
      const def = emo ? EMOTES[emo] : null;
      const show = !!def && (def.loop ? et % 3 < 1.6 : et < 1.8);
      bubble.current.visible = show;
      if (show && def) {
        if (s.bubbleKey !== def.bubble) { s.bubbleKey = def.bubble; (bubble.current.material as THREE.SpriteMaterial).map = bubbleTexture(def.bubble); (bubble.current.material as THREE.SpriteMaterial).needsUpdate = true; }
        const pop = Math.min(1, (def.loop ? et % 3 : et) / 0.15);
        bubble.current.scale.set(1.15 * pop, 0.5 * pop, 1);
        bubble.current.position.y = 2.5 + (regalia ? 0.35 : 0) + L.position.y + Math.sin(now / 300) * 0.03;
      }
    }
    // blob shadow + hp bar
    if (blob.current) { blob.current.position.set(0, s.groundY - p.ry + 0.03, 0); const h = Math.max(0, p.ry - s.groundY); blob.current.scale.setScalar(Math.max(0.3, 1 - h * 0.12)); blob.current.visible = p.st !== 'dead'; }
    if (hpBar.current) { hpBar.current.scale.x = Math.max(0.001, p.hp / 100); hpBar.current.position.x = -(1 - p.hp / 100) * 0.45; }
    // fighters squeezed between the camera and the action get hidden so they never fill the screen
    if (!isYou && !preview) { const cp = (_.camera as THREE.Camera).position; root.current.visible = Math.hypot(cp.x - p.rx, cp.y - (p.ry + 1), cp.z - p.rz) > 1.7; }
    if (tag.current) { tag.current.visible = showTag && !isYou && p.st !== 'dead' && p.hp < 100; tag.current.quaternion.copy((_.camera as THREE.Camera).quaternion); tag.current.position.set(p.rx, p.ry + 2.25, p.rz); }
  });

  return (
    <>
      <group ref={root}>
        <group ref={lean}><primitive object={inst.root} /></group>
        <sprite ref={bubble} visible={false} position={[0, 2.5, 0]}>
          <spriteMaterial transparent depthWrite={false} toneMapped={false} />
        </sprite>
        <mesh ref={chargeRing} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
          <ringGeometry args={[0.55, 0.62, 48]} />
          <meshBasicMaterial color={PALETTE.green} transparent depthWrite={false} toneMapped={false} />
        </mesh>
        <mesh ref={blob} rotation={[-Math.PI / 2, 0, 0]} renderOrder={-1}>
          <planeGeometry args={[1.3, 1.3]} />
          <meshBasicMaterial map={fxTextures.glow} color={PALETTE.dark} transparent opacity={0.45} depthWrite={false} />
        </mesh>
      </group>
      {showTag && !isYou && (
        <group ref={tag}>
          <mesh><planeGeometry args={[0.94, 0.11]} /><meshBasicMaterial color={PALETTE.dark} transparent opacity={0.65} depthTest={false} /></mesh>
          <mesh ref={hpBar} position={[0, 0, 0.001]} renderOrder={2}><planeGeometry args={[0.9, 0.07]} /><meshBasicMaterial color={PALETTE.green} depthTest={false} /></mesh>
        </group>
      )}
    </>
  );
}

export function NameTag({ name, bot, role, get, ally }: { name: string; bot: boolean; role?: string; get: () => RenderPlayer | undefined; ally?: boolean }) {
  const g = useRef<THREE.Group>(null!);
  const div = useRef<HTMLDivElement>(null);
  useFrame(({ camera }) => {
    const p = get();
    if (!p || !g.current) return;
    g.current.position.set(p.rx, p.ry + 2.5, p.rz);
    const d = camera.position.distanceTo(g.current.position);
    g.current.visible = p.st !== 'dead' && d < 38;
    if (div.current) div.current.style.opacity = String(Math.max(0, Math.min(1, (38 - d) / 10)));
  });
  return (
    <group ref={g}>
      <Html center zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
        <div ref={div} className={`nametag ${role === 'master' ? 'master' : ''} ${ally === true ? 'ally' : ally === false ? 'enemy' : ''}`}>{name}{role === 'master' ? <span className="bot-badge">MASTER</span> : role === 'dummy' ? <span className="bot-badge dummy">DUMMY</span> : bot && <span className="bot-badge">BOT</span>}</div>
      </Html>
    </group>
  );
}

