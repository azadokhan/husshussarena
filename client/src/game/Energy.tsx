// Energy weapons + combat VFX layer: laser bolts and plasma crescents in flight, beams, muzzle flashes,
// impact lights, ground scorch/crack decals, knockout shatter and launch streaks.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { MapDef } from '../../../shared/maps';
import type { FxEvent, Snapshot } from '../../../shared/types';
import { raycast } from '../../../server/physics';
import { meta, snapSubs, snaps } from '../net';
import { playback, view } from './interp';
import { addTrauma, burst } from './fxState';
import { PALETTE, fxTextures } from './materials';
import { Q, settings } from './settings';
import { sfx } from './audio';

const MAX_SHOTS = 64, MAX_BEAMS = 24, MAX_DECALS = 28, MAX_SHARDS = 140;
const BEAM_STYLE: Record<string, { life: number; core: number; glow: number; color: string }> = {
  ray: { life: 0.26, core: 0.07, glow: 0.2, color: '#F2FFE6' },
  overload: { life: 0.18, core: 0.12, glow: 0.3, color: '#F2FFE6' },
  rail: { life: 0.45, core: 0.1, glow: 0.28, color: '#FFFFFF' },
  railgun: { life: 0.65, core: 0.18, glow: 0.5, color: '#FFFFFF' },
};

// crack decal texture (dark radial fissures)
const crackTex = (() => {
  const s = 256, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(32,39,32,0.55)'); g.addColorStop(0.35, 'rgba(32,39,32,0.22)'); g.addColorStop(1, 'rgba(32,39,32,0)');
  x.fillStyle = g; x.fillRect(0, 0, s, s);
  x.strokeStyle = 'rgba(20,24,20,0.85)'; x.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    let a = (i / 9) * Math.PI * 2 + Math.random() * 0.4, r = 8, px = s / 2, py = s / 2;
    x.lineWidth = 5;
    x.beginPath(); x.moveTo(px, py);
    while (r < s * 0.46) { r += 10 + Math.random() * 14; a += (Math.random() - 0.5) * 0.6; px = s / 2 + Math.cos(a) * r; py = s / 2 + Math.sin(a) * r; x.lineTo(px, py); x.lineWidth = Math.max(1, x.lineWidth - 0.5); }
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();

// soft dark streak for rail scorch trails
const lineTex = (() => {
  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, 'rgba(32,39,32,0)'); g.addColorStop(0.5, 'rgba(32,39,32,0.75)'); g.addColorStop(1, 'rgba(32,39,32,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();

interface Beam { g: THREE.Group; core: THREE.Mesh; glow: THREE.Mesh; flare: THREE.Sprite; t: number; life: number; w: number; gw: number }
interface Decal { m: THREE.Mesh; t: number; life: number }
interface Shard { x: number; y: number; z: number; vx: number; vy: number; vz: number; rx: number; ry: number; t: number; life: number; s: number; floor: number; c: THREE.Color }

export function EnergyFx({ map }: { map: MapDef }) {
  const { scene } = useThree();
  const bolts = useRef<THREE.InstancedMesh>(null!);
  const boltGlow = useRef<THREE.InstancedMesh>(null!);
  const waves = useRef<THREE.InstancedMesh>(null!);
  const shardMesh = useRef<THREE.InstancedMesh>(null!);
  const lights = useRef<THREE.PointLight[]>([]);
  const st = useRef({ beams: [] as Beam[], decals: [] as Decal[], shards: [] as Shard[], lightT: [0, 0], lightI: [0, 0], nextLight: 0, flashes: [] as { s: THREE.Sprite; t: number; life: number; size: number }[], events: [] as FxEvent[] });
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const tmpV = useMemo(() => new THREE.Vector3(), []);

  // pools
  useEffect(() => {
    const s = st.current;
    const coreGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
    for (let i = 0; i < MAX_BEAMS; i++) {
      const g = new THREE.Group();
      const core = new THREE.Mesh(coreGeo, new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, toneMapped: false, depthWrite: false }));
      const glow = new THREE.Mesh(coreGeo, new THREE.MeshBasicMaterial({ color: '#8FD45A', transparent: true, opacity: 0.6, toneMapped: false, depthWrite: false }));
      const flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: fxTextures.glow, color: '#B6EE7A', transparent: true, depthWrite: false, toneMapped: false }));
      core.renderOrder = 3; glow.renderOrder = 2; // white-hot core drawn over the green glow
      g.add(core, glow); g.visible = false; flare.visible = false;
      scene.add(g, flare);
      s.beams.push({ g, core, glow, flare, t: 1, life: 1, w: 0.05, gw: 0.2 });
    }
    const decalGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_DECALS; i++) {
      const m = new THREE.Mesh(decalGeo, new THREE.MeshBasicMaterial({ map: crackTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.visible = false; m.renderOrder = -1; scene.add(m);
      s.decals.push({ m, t: 1, life: 1 });
    }
    for (let i = 0; i < 10; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: fxTextures.glow, color: '#B6EE7A', transparent: true, depthWrite: false, toneMapped: false }));
      sp.visible = false; scene.add(sp); s.flashes.push({ s: sp, t: 1, life: 1, size: 1 });
    }
    // impact lights only on High (every lit surface pays for them); count fixed so shaders never change mid-match
    if (settings.get().quality === 'high') for (let i = 0; i < 2; i++) { const l = new THREE.PointLight('#C8FF9A', 0, 14, 1.6); scene.add(l); lights.current.push(l); }
    shardMesh.current?.setColorAt(0, new THREE.Color(1, 1, 1)); // per-shard colour from the start
    const sub = (sn: Snapshot) => { for (const e of sn.fx) if (e.t === 'shot' || e.t === 'beam' || e.t === 'elim' || e.t === 'finisher' || e.t === 'smash' || e.t === 'slam' || (e.t === 'hit' && (e.d ?? 0) >= 16) || (e.t === 'parry' && e.k === 'deflect')) s.events.push(e); };
    snapSubs.add(sub);
    return () => {
      snapSubs.delete(sub);
      for (const b of s.beams) scene.remove(b.g, b.flare);
      for (const d of s.decals) scene.remove(d.m);
      for (const f of s.flashes) scene.remove(f.s);
      for (const l of lights.current) scene.remove(l);
      s.beams = []; s.decals = []; s.flashes = []; lights.current = [];
    };
  }, [scene]);

  const flash = (x: number, y: number, z: number, size: number, life: number, color = '#B6EE7A') => {
    const f = st.current.flashes.find((q) => q.t >= q.life);
    if (!f) return;
    f.t = 0; f.life = life; f.size = size; f.s.position.set(x, y, z); (f.s.material as THREE.SpriteMaterial).color.set(color); f.s.visible = true;
  };
  const light = (x: number, y: number, z: number, intensity: number, color = '#C8FF9A') => {
    if (!lights.current.length) return;
    const s = st.current, i = s.nextLight++ % lights.current.length, l = lights.current[i];
    if (!l) return;
    l.position.set(x, y, z); l.color.set(color); s.lightI[i] = intensity; s.lightT[i] = 0; l.intensity = intensity;
  };
  const decal = (x: number, yHint: number, z: number, size: number, life = 4) => {
    const g = raycast(map, x, yHint + 0.6, z, 0, -1, 0, 4);
    if (g === null) return;
    const s = st.current, d = s.decals.find((q) => q.t >= q.life) ?? s.decals.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b));
    d.t = 0; d.life = life;
    d.m.position.set(x, yHint + 0.6 - g + 0.03, z); d.m.rotation.set(0, Math.random() * 6.28, 0); d.m.scale.set(size, 1, size); d.m.visible = true;
    const dm = d.m.material as THREE.MeshBasicMaterial; dm.opacity = 1; if (d.m.userData.line) { dm.map = crackTex; dm.color.set('#FFFFFF'); dm.needsUpdate = true; d.m.userData.line = false; }
  };
  /** Scorched streak along the ground under a rail shot. */
  const scorchLine = (x: number, yHint: number, z: number, dx: number, dz: number, len: number, width: number) => {
    const mx = x + dx * len / 2, mz = z + dz * len / 2;
    const g = raycast(map, mx, yHint + 0.6, mz, 0, -1, 0, 4);
    if (g === null) return;
    const s = st.current, d = s.decals.find((q) => q.t >= q.life) ?? s.decals[0];
    const mat = d.m.material as THREE.MeshBasicMaterial;
    d.t = 0; d.life = 3.5;
    d.m.position.set(mx, yHint + 0.6 - g + 0.03, mz);
    d.m.rotation.set(0, Math.atan2(dx, dz), 0);
    d.m.scale.set(width, 1, len);
    mat.map = lineTex; mat.color.set('#5FA82E'); mat.needsUpdate = true; mat.opacity = 1; d.m.visible = true;
    d.m.userData.line = true;
  };
  const shatter = (x: number, y: number, z: number, colors: string[]) => {
    const s = st.current;
    const n = Math.round(26 * Q(settings.get().quality).particles);
    for (let i = 0; i < n; i++) {
      if (s.shards.length >= MAX_SHARDS) s.shards.shift();
      const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 7;
      s.shards.push({ x, y: y + Math.random() * 1.4, z, vx: Math.cos(a) * sp, vy: 3 + Math.random() * 7, vz: Math.sin(a) * sp, rx: Math.random() * 6, ry: Math.random() * 6, t: 0, life: 1.4 + Math.random() * 0.6, s: 0.1 + Math.random() * 0.14, floor: y - 1.1, c: new THREE.Color(colors[i % colors.length]) });
    }
  };

  useFrame(({ camera }, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const s = st.current;
    const now = performance.now();

    // ---- events ----
    while (s.events.length) {
      const e = s.events.shift()!;
      const pos = { x: e.x, y: e.y, z: e.z };
      const near = Math.hypot(camera.position.x - e.x, camera.position.z - e.z) < 18;
      switch (e.t) {
        case 'shot':
          if (e.k === 'impact') { flash(e.x, e.y, e.z, 1.2, 0.18); burst({ kind: 'spark', ...pos, n: 6, color: '#C8FF9A', speed: 4 }); decal(e.x, e.y - 1.15, e.z, 0.8, 2.5); break; }
          { const a = e.a ? view.get(e.a) : undefined; const yaw = a?.ryaw ?? 0; const mx = e.x - Math.sin(yaw) * 0.9, mz = e.z - Math.cos(yaw) * 0.9;
            flash(mx, e.y + 0.1, mz, e.k === 'crescent' ? 3 : e.k === 'wave' ? 2.2 : 1.3, 0.12);
            burst({ kind: 'spark', x: mx, y: e.y + 0.1, z: mz, n: e.k === 'bolt' ? 3 : 8, color: '#D8FFB0', speed: 3 }); }
          sfx.laser(e.k === 'bolt' ? 'bolt' : 'wave', pos);
          break;
        case 'beam': {
          const style = BEAM_STYLE[e.k ?? 'ray'] ?? BEAM_STYLE.ray;
          const b = s.beams.find((q) => q.t >= q.life) ?? s.beams[0];
          const len = Math.max(0.5, e.d ?? 10), dx = e.dx ?? 0, dz = e.dz ?? -1;
          b.t = 0; b.life = style.life; b.w = style.core; b.gw = style.glow;
          b.g.position.set(e.x, e.y, e.z);
          b.g.lookAt(e.x + dx, e.y, e.z + dz);
          b.g.scale.set(1, 1, len);
          (b.core.material as THREE.MeshBasicMaterial).color.set(style.color);
          b.g.visible = true;
          const ex = e.x + dx * len, ez = e.z + dz * len;
          b.flare.position.set(ex, e.y, ez); b.flare.visible = true;
          flash(e.x, e.y, e.z, style.glow * 8, style.life * 0.8);
          burst({ kind: 'spark', x: ex, y: e.y, z: ez, n: e.k === 'overload' ? 2 : 10, color: style.color, speed: 6 });
          if (e.k !== 'overload') { light(ex, e.y, ez, e.k === 'railgun' ? 60 : 25, style.color); decal(ex, e.y - 1.15, ez, e.k === 'railgun' ? 2.6 : 1.4, 4); }
          if (e.k !== 'overload') scorchLine(e.x, e.y - 1.15, e.z, dx, dz, len, e.k === 'railgun' ? 1.1 : e.k === 'rail' ? 0.6 : 0.35);
          if (e.k === 'railgun' || e.k === 'rail') { if (near) addTrauma(e.k === 'railgun' ? 0.45 : 0.2); }
          sfx.laser(e.k === 'overload' ? 'overload' : e.k === 'ray' ? 'beam' : 'rail', pos);
          break;
        }
        case 'parry': // deflected energy
          flash(e.x, e.y, e.z, 3, 0.25, '#FFFFFF'); light(e.x, e.y, e.z, 30, '#FFFFFF');
          burst({ kind: 'spark', ...pos, n: 14, color: '#FFFFFF', speed: 8 });
          break;
        case 'finisher':
          light(e.x, e.y, e.z, 50); decal(e.x, e.y - 1.1, e.z, 3.2, 5);
          break;
        case 'hit':
          light(e.x, e.y, e.z, 14);
          if ((e.d ?? 0) >= 22) decal(e.x, e.y - 1.1, e.z, 1.6, 3);
          break;
        case 'smash':
          if (e.k === 'quake' || e.k === 'nova' || e.k === 'cleave' || e.k === 'burst') { const a = e.a ? view.get(e.a) : undefined; setTimeout(() => { decal(a?.rx ?? e.x, a?.ry ?? e.y, a?.rz ?? e.z, e.k === 'quake' ? 6.5 : 4, 6); light(a?.rx ?? e.x, (a?.ry ?? e.y) + 1, a?.rz ?? e.z, 45); }, 180); }
          break;
        case 'slam':
          decal(e.x, e.y, e.z, 4.5, 5); light(e.x, e.y + 1, e.z, 35);
          break;
        case 'elim': {
          const v = e.v ? view.get(e.v) : undefined;
          shatter(e.x, e.y - 1 + 0.6, e.z, v ? [v.cos.primary, v.cos.accent, PALETTE.white, PALETTE.green] : [PALETTE.green, PALETTE.white]);
          light(e.x, e.y, e.z, 55, '#FFFFFF'); flash(e.x, e.y, e.z, 5, 0.4, '#FFFFFF');
          break;
        }
      }
    }

    // ---- shots in flight ----
    const snap = snaps.length ? snaps[snaps.length - 1] : null;
    let nb = 0, nw = 0;
    if (snap?.s.pr) {
      // same timeline as the fighters: server time being drawn right now, relative to this snapshot
      const age = Math.min(0.25, Math.max(-0.25, now / 1000 - playback.offset - playback.delay - snap.s.t));
      for (const p of snap.s.pr) {
        const x = p.x + p.vx * age, z = p.z + p.vz * age;
        const yaw = Math.atan2(p.vx, p.vz);
        if (p.k === 'bolt' && nb < MAX_SHOTS) {
          dummy.position.set(x, p.y, z); dummy.rotation.set(0, yaw, 0); dummy.scale.set(0.09, 0.09, 1.3); dummy.updateMatrix();
          bolts.current.setMatrixAt(nb, dummy.matrix);
          dummy.scale.set(0.3, 0.3, 1.9); dummy.updateMatrix();
          boltGlow.current.setMatrixAt(nb, dummy.matrix);
          nb++;
          if (Math.random() < dt * 30) burst({ kind: 'energy', x, y: p.y, z, n: 1, color: p.o === meta.you ? '#D8FFB0' : '#A8E66A', speed: 0.4, size: 0.5 });
        } else if (p.k === 'wave' && nw < MAX_SHOTS) {
          dummy.position.set(x, p.y - 0.1, z); dummy.rotation.set(0, yaw, 0); dummy.scale.set(1.25, 1, 1.25); dummy.updateMatrix();
          waves.current.setMatrixAt(nw, dummy.matrix);
          nw++;
          if (Math.random() < dt * 40) burst({ kind: 'energy', x: x + (Math.random() - 0.5) * 1.6, y: p.y, z: z + (Math.random() - 0.5) * 1.6, n: 1, color: '#C8FF9A', speed: 0.6, size: 0.7 });
        }
      }
    }
    bolts.current.count = nb; boltGlow.current.count = nb; waves.current.count = nw;
    bolts.current.instanceMatrix.needsUpdate = true; boltGlow.current.instanceMatrix.needsUpdate = true; waves.current.instanceMatrix.needsUpdate = true;

    // ---- beams / flashes / lights / decals ----
    for (const b of s.beams) {
      if (b.t >= b.life) continue;
      b.t += dt;
      const k = Math.min(1, b.t / b.life), w = 1 - k * k;
      b.core.scale.set(b.w * w, b.w * w, 1); b.glow.scale.set(b.gw * (0.6 + k * 0.6), b.gw * (0.6 + k * 0.6), 1);
      (b.glow.material as THREE.MeshBasicMaterial).opacity = 0.62 * (1 - k);
      (b.flare.material as THREE.SpriteMaterial).opacity = 1 - k; b.flare.scale.setScalar(b.gw * 9 * (0.5 + k));
      if (b.t >= b.life) { b.g.visible = false; b.flare.visible = false; }
    }
    for (const f of s.flashes) {
      if (f.t >= f.life) continue;
      f.t += dt; const k = Math.min(1, f.t / f.life);
      f.s.scale.setScalar(f.size * (0.5 + k)); (f.s.material as THREE.SpriteMaterial).opacity = 1 - k;
      if (f.t >= f.life) f.s.visible = false;
    }
    lights.current.forEach((l, i) => { if (l.intensity > 0) { s.lightT[i] += dt; l.intensity = Math.max(0, s.lightI[i] * (1 - s.lightT[i] / 0.35)); } });
    for (const d of s.decals) {
      if (d.t >= d.life) continue;
      d.t += dt; const dmat = d.m.material as THREE.MeshBasicMaterial; dmat.opacity = Math.min(1, (d.life - d.t) / 1.2);
      if (d.m.userData.line) dmat.color.setRGB(0.37 * (1 - Math.min(1, d.t / 0.8)) + 0.13, 0.66 * (1 - Math.min(1, d.t / 0.8)) + 0.15, 0.18 * (1 - Math.min(1, d.t / 0.8)) + 0.13);
      if (d.t >= d.life) d.m.visible = false;
    }

    // ---- knockout shards ----
    let ns = 0;
    const shards = s.shards;
    for (let i = shards.length - 1; i >= 0; i--) {
      const p = shards[i];
      p.t += dt;
      if (p.t > p.life) { shards.splice(i, 1); continue; }
      p.vy -= 22 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rx += dt * 9; p.ry += dt * 7;
      if (p.y < p.floor) { p.y = p.floor; p.vy *= -0.35; p.vx *= 0.6; p.vz *= 0.6; }
      const sc = p.s * Math.min(1, (p.life - p.t) / 0.4);
      dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(p.rx, p.ry, 0); dummy.scale.setScalar(sc); dummy.updateMatrix();
      shardMesh.current.setMatrixAt(ns, dummy.matrix); shardMesh.current.setColorAt(ns, p.c);
      ns++;
    }
    shardMesh.current.count = ns; shardMesh.current.instanceMatrix.needsUpdate = true;
    if (shardMesh.current.instanceColor) shardMesh.current.instanceColor.needsUpdate = true;

    // ---- launch streaks: fighters sent flying leave a comet trail ----
    for (const p of view.values()) {
      if (p.st !== 'stun' && p.st !== 'air') continue;
      const sp = Math.hypot(p.vx, p.vz, p.vy * 0.6);
      if (sp < 13 || Math.random() > dt * 40) continue;
      tmpV.set(p.vx, p.vy, p.vz).normalize();
      burst({ kind: 'spark', x: p.rx - tmpV.x * 0.4, y: p.ry + 1, z: p.rz - tmpV.z * 0.4, n: 1, color: PALETTE.white, speed: 0.5, size: 1.4 });
    }
    void up;
  });

  const boltGeo = useMemo(() => new THREE.CapsuleGeometry(0.5, 1, 4, 8).rotateX(Math.PI / 2), []);
  const waveGeo = useMemo(() => new THREE.TorusGeometry(1, 0.07, 6, 28, Math.PI * 0.8).rotateX(Math.PI / 2).rotateY(Math.PI * 0.1), []);
  return (
    <>
      <instancedMesh ref={bolts} args={[boltGeo, undefined, MAX_SHOTS]} frustumCulled={false}>
        <meshBasicMaterial color="#F2FFE6" toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={boltGlow} args={[boltGeo, undefined, MAX_SHOTS]} frustumCulled={false}>
        <meshBasicMaterial color="#8FD45A" transparent opacity={0.6} depthWrite={false} toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={waves} args={[waveGeo, undefined, MAX_SHOTS]} frustumCulled={false}>
        <meshBasicMaterial color="#9BDD5C" transparent opacity={0.9} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
      </instancedMesh>
      <instancedMesh ref={shardMesh} args={[new THREE.TetrahedronGeometry(1), undefined, MAX_SHARDS]} frustumCulled={false}>
        <meshToonMaterial color="#FFFFFF" />
      </instancedMesh>
    </>
  );
}
