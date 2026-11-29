import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Box, MapDef } from '../../../shared/maps';
import { latest } from '../net';
import { PALETTE, addWind, globalUniforms, toon, toonRamp } from './materials';
import { createPickup } from './assets';
import { Q, settings } from './settings';

// ---------- palette tints (shades of the four brand colours) ----------
const C = {
  grassA: '#9DD46C', grassB: '#8AC560', grassC: '#B4DE8C', grassDark: '#6A9C4E', path: '#E3EDD6',
  stone: PALETTE.off, stoneShade: '#DDE5D8', trim: PALETTE.dark, rock: '#D2DACC', rockDark: '#AEB9A8', moss: '#9CD668',
  wood: '#5E6A52', woodLight: '#7C886D', leafA: '#94D660', leafB: '#A8E66A', leafC: '#7DC250', trunk: '#4C5642',
  water: '#7CC39B', island: '#C4CDBE',
};

// deterministic noise
function hash(x: number, y: number) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x: number, y: number) => vnoise(x, y) * 0.55 + vnoise(x * 2.1, y * 2.1) * 0.3 + vnoise(x * 4.3, y * 4.3) * 0.15;
function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }

// ---------- instanced batch helper ----------
type Part = { geo: string; mat: string; m: THREE.Matrix4 };
const tmpO = new THREE.Object3D();
function mtx(x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0) {
  tmpO.position.set(x, y, z); tmpO.rotation.set(rx, ry, rz); tmpO.scale.set(sx, sy, sz); tmpO.updateMatrix(); return tmpO.matrix.clone();
}
function rockGeo(seed: number) {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const r = rng(seed);
  const p = g.attributes.position as THREE.BufferAttribute;
  const seen = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!seen.has(k)) seen.set(k, 0.78 + r() * 0.35);
    const s = seen.get(k)!;
    p.setXYZ(i, p.getX(i) * s, Math.max(-0.35, p.getY(i)) * s, p.getZ(i) * s);
  }
  g.computeVertexNormals();
  // moss on upward faces
  const n = g.attributes.normal as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 3);
  const rock = new THREE.Color(C.rock), moss = new THREE.Color(C.moss), dark = new THREE.Color(C.rockDark);
  for (let i = 0; i < p.count; i++) { const up = n.getY(i); const c = up > 0.55 ? moss : up < -0.2 ? dark : rock; col.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g.toNonIndexed();
}
const GEO: Record<string, () => THREE.BufferGeometry> = {
  box: () => new THREE.BoxGeometry(1, 1, 1),
  rbox: () => new RoundedBoxGeometry(1, 1, 1, 2, 0.08),
  cyl: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 14),
  trunk: () => new THREE.CylinderGeometry(0.16, 0.3, 1, 8).translate(0, 0.5, 0),
  canopy: () => { const g = new THREE.IcosahedronGeometry(1, 2); g.scale(1, 0.82, 1); return g; },
  cone: () => new THREE.ConeGeometry(1, 1, 9).translate(0, 0.5, 0),
  rock0: () => rockGeo(3), rock1: () => rockGeo(17), rock2: () => rockGeo(41),
  flower: () => new THREE.IcosahedronGeometry(0.09, 0),
  disc: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
  tor: () => new THREE.TorusGeometry(1, 0.06, 6, 28),
};
const MAT: Record<string, () => THREE.Material> = {
  stone: () => toon(C.stone), stoneShade: () => toon(C.stoneShade), trim: () => toon(C.trim), wood: () => toon(C.wood), woodLight: () => toon(C.woodLight),
  green: () => toon(PALETTE.green), glowGreen: () => toon(PALETTE.green, { emissive: PALETTE.green, ei: 0.9 }), white: () => toon(PALETTE.white), window: () => toon('#2C352B', { emissive: '#A8E66A', ei: 0.08 }),
  rock: () => toon('#ffffff', { vcol: true }), leafA: () => toon(C.leafA, { wind: 0.05 }), leafB: () => toon(C.leafB, { wind: 0.05 }), leafC: () => toon(C.leafC, { wind: 0.04 }),
  trunk: () => toon(C.trunk), flower: () => toon(PALETTE.white, { emissive: PALETTE.white, ei: 0.15 }), island: () => toon(C.island), grassTop: () => toon(C.grassB),
};

function Batches({ parts }: { parts: Part[] }) {
  const groups = useMemo(() => {
    const g = new Map<string, Part[]>();
    for (const p of parts) { const k = `${p.geo}|${p.mat}`; if (!g.has(k)) g.set(k, []); g.get(k)!.push(p); }
    return [...g.entries()].map(([k, list]) => { const [geo, mat] = k.split('|'); return { k, geo: GEO[geo](), mat: MAT[mat](), list }; });
  }, [parts]);
  return <>{groups.map((g) => <Batch key={g.k} geo={g.geo} mat={g.mat} list={g.list} />)}</>;
}
function Batch({ geo, mat, list }: { geo: THREE.BufferGeometry; mat: THREE.Material; list: Part[] }) {
  const ref = useRef<THREE.InstancedMesh>(null!);
  useLayoutEffect(() => {
    list.forEach((p, i) => ref.current.setMatrixAt(i, p.m));
    ref.current.instanceMatrix.needsUpdate = true;
    ref.current.computeBoundingSphere();
  }, [list]);
  return <instancedMesh ref={ref} args={[geo, mat, list.length]} castShadow receiveShadow />;
}

// ---------- structure builders (visual detail on top of the unchanged colliders) ----------
function buildParts(map: MapDef): { parts: Part[]; solids: { box: Box; mat: string; radius: number }[]; banners: [number, number, number, number][] } {
  const parts: Part[] = [];
  const solids: { box: Box; mat: string; radius: number }[] = [];
  const banners: [number, number, number, number][] = [];
  const P = (geo: string, mat: string, m: THREE.Matrix4) => parts.push({ geo, mat, m });
  const roofs = map.boxes.filter((b) => b.kind === 'roof');
  const r = rng(99);

  for (const b of map.boxes) {
    const top = b.y + b.h / 2, bot = b.y - b.h / 2;
    switch (b.kind) {
      case 'stone': {
        const roof = roofs.find((rf) => Math.abs(rf.x - b.x) < 0.1 && Math.abs(rf.z - b.z) < 0.1);
        if (roof) {
          // house: walls, plinth, corner trims, windows, door
          solids.push({ box: b, mat: 'stone', radius: 0.12 });
          P('box', 'trim', mtx(b.x, 0.25, b.z, b.w + 0.12, 0.5, b.d + 0.12));
          for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P('box', 'stoneShade', mtx(b.x + sx * (b.w / 2), b.y, b.z + sz * (b.d / 2), 0.4, b.h, 0.4));
          const floors = Math.round(b.h / 3.2);
          for (let f = 0; f < floors; f++) {
            const wy = 1.7 + f * 3.2;
            P('box', 'trim', mtx(b.x, wy + 1.35, b.z, b.w + 0.1, 0.14, b.d + 0.1));
            for (const side of [0, 1, 2, 3]) {
              const alongX = side < 2, len = alongX ? b.w : b.d, sgn = side % 2 ? 1 : -1;
              for (const off of [-len / 4, len / 4]) {
                if (side === 1 && f === 0 && Math.abs(off) < len / 3 && off > 0) continue;
                const x = alongX ? b.x + off : b.x + sgn * (b.w / 2 + 0.02);
                const z = alongX ? b.z + sgn * (b.d / 2 + 0.02) : b.z + off;
                const [fw, fd] = alongX ? [1.15, 0.12] : [0.12, 1.15];
                P('box', 'white', mtx(x, wy, z, fw, 1.35, fd));
                P('box', 'window', mtx(x + (alongX ? 0 : sgn * 0.03), wy + 0.02, z + (alongX ? sgn * 0.03 : 0), alongX ? 0.9 : 0.1, 1.1, alongX ? 0.1 : 0.9));
                P('box', 'green', mtx(x + (alongX ? 0 : sgn * 0.12), wy - 0.72, z + (alongX ? sgn * 0.12 : 0), alongX ? 1.2 : 0.3, 0.22, alongX ? 0.3 : 1.2));
              }
            }
          }
          // door on +z
          P('box', 'wood', mtx(b.x + b.w / 4, 1.1, b.z + b.d / 2 + 0.04, 1.2, 2.2, 0.12));
          P('box', 'trim', mtx(b.x + b.w / 4, 2.3, b.z + b.d / 2 + 0.1, 1.5, 0.18, 0.25));
          // roof terrace parapet + chimney
          const rt = roof.y + roof.h / 2;
          for (const [px, pz, pw, pd] of [[0, -1, roof.w, 0.25], [0, 1, roof.w, 0.25], [-1, 0, 0.25, roof.d], [1, 0, 0.25, roof.d]]) {
            P('rbox', 'stone', mtx(roof.x + px * (roof.w / 2 - 0.12), rt + 0.2, roof.z + pz * (roof.d / 2 - 0.12), pw, 0.4, pd));
          }
          P('box', 'stoneShade', mtx(b.x - b.w / 3, rt + 0.8, b.z - b.d / 3, 0.7, 1.6, 0.7));
          P('box', 'trim', mtx(b.x - b.w / 3, rt + 1.65, b.z - b.d / 3, 0.85, 0.15, 0.85));
          banners.push([b.x + b.w / 3, rt, b.z - b.d / 3, 2.2]);
        } else if (b.h >= 3.5 && b.w <= 1.5) {
          // column
          P('cyl', 'stone', mtx(b.x, b.y, b.z, b.w * 0.85, b.h, b.d * 0.85));
          P('rbox', 'stoneShade', mtx(b.x, bot + 0.2, b.z, b.w + 0.2, 0.4, b.d + 0.2));
          P('rbox', 'stoneShade', mtx(b.x, top - 0.2, b.z, b.w + 0.25, 0.4, b.d + 0.25));
          P('box', 'green', mtx(b.x, top - 0.55, b.z, b.w * 0.9, 0.12, b.d * 0.9));
        } else if (b.h >= 6 && b.w <= 4.5) {
          // tower
          solids.push({ box: b, mat: 'stone', radius: 0.15 });
          for (let y = 1.5; y < b.h - 0.5; y += 2.6) for (const s of [-1, 1]) P('box', 'window', mtx(b.x + s * (b.w / 2 + 0.01), bot + y + 0.6, b.z, 0.1, 1.0, 0.45));
          P('box', 'trim', mtx(b.x, top - 0.3, b.z, b.w + 0.15, 0.3, b.d + 0.15));
          P('box', 'trim', mtx(b.x, bot + 0.25, b.z, b.w + 0.15, 0.5, b.d + 0.15));
        } else {
          // plaza / stage
          solids.push({ box: b, mat: 'stone', radius: 0.1 });
          P('box', 'trim', mtx(b.x, top - 0.12, b.z, b.w + 0.06, 0.14, b.d + 0.06));
          P('box', 'stoneShade', mtx(b.x, top + 0.012, b.z, b.w - 0.6, 0.02, b.d - 0.6));
          if (b.w >= 10) for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; P('box', 'glowGreen', mtx(b.x + Math.cos(a) * 4.6, top + 0.03, b.z + Math.sin(a) * 4.6, 0.5, 0.03, 0.5, 0, a, 0)); }
        }
        break;
      }
      case 'roof': solids.push({ box: b, mat: 'green', radius: 0.08 }); break;
      case 'wall': {
        solids.push({ box: b, mat: 'stone', radius: 0.06 });
        P('box', 'trim', mtx(b.x, top - 0.2, b.z, b.w + 0.08, 0.14, b.d + 0.08));
        const along = b.w >= b.d, len = along ? b.w : b.d, n = Math.max(1, Math.floor(len / 1.4));
        for (let i = 0; i < n; i++) { const o = -len / 2 + (i + 0.5) * (len / n); P('rbox', 'stoneShade', mtx(b.x + (along ? o : 0), top + 0.3, b.z + (along ? 0 : o), along ? 0.7 : b.w + 0.1, 0.6, along ? b.d + 0.1 : 0.7)); }
        P('box', 'trim', mtx(b.x, bot + 0.2, b.z, b.w + 0.1, 0.4, b.d + 0.1));
        break;
      }
      case 'wood': {
        if (b.h <= 0.6 && b.w * b.d > 6) {
          // decks (bridge, tower platform): planks + rails
          const along = b.w > b.d;
          const n = Math.floor((along ? b.w : b.d) / 0.5);
          if (b.w * b.d >= 400) for (let k = -2; k <= 2; k++) P('box', 'trim', mtx(b.x + k * 8, b.y + b.h / 2 + 0.004, b.z, 0.12, 0.01, b.d - 0.4));
          for (let i = 0; i < n; i++) {
            const o = -((along ? b.w : b.d) / 2) + 0.25 + i * 0.5;
            const big = b.w * b.d >= 400; // dojo floor: light tatami instead of dark planks
            P('box', big ? (Math.floor(i / 2) % 2 ? 'stone' : 'stoneShade') : i % 2 ? 'wood' : 'woodLight', mtx(b.x + (along ? o : 0), b.y, b.z + (along ? 0 : o), along ? 0.46 : b.w, b.h, along ? b.d : 0.46));
          }
          if (b.w * b.d < 40) for (const s of [-1, 1]) {
            P('box', 'trim', mtx(b.x, top + 0.45, b.z + s * (b.d / 2 - 0.1), b.w, 0.08, 0.08));
            for (let i = 0; i <= 4; i++) P('box', 'wood', mtx(b.x - b.w / 2 + (i / 4) * b.w, top + 0.25, b.z + s * (b.d / 2 - 0.1), 0.12, 0.5, 0.12));
          } else for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P('box', 'wood', mtx(b.x + sx * (b.w / 2 - 0.2), top + 1.3, b.z + sz * (b.d / 2 - 0.2), 0.25, 2.6, 0.25));
        } else {
          // crate / step: frame + panels
          P('box', 'woodLight', mtx(b.x, b.y, b.z, b.w - 0.06, b.h - 0.06, b.d - 0.06));
          const e = 0.12;
          for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P('box', 'wood', mtx(b.x + sx * (b.w / 2 - e / 2), b.y, b.z + sz * (b.d / 2 - e / 2), e, b.h, e));
          for (const sy of [-1, 1]) { P('box', 'wood', mtx(b.x, b.y + sy * (b.h / 2 - e / 2), b.z, b.w, e, b.d)); }
        }
        break;
      }
      case 'rock': {
        if (b.w >= 5) {
          // terraced hill tier: cliff + grassy cap + boulders at the foot
          solids.push({ box: { ...b, h: b.h - 0.15, y: b.y - 0.075 }, mat: 'rockSide', radius: 0.35 });
          P('rbox', 'grassTop', mtx(b.x, top - 0.12, b.z, b.w + 0.2, 0.28, b.d + 0.2));
          const per = Math.ceil((b.w + b.d) / 3);
          for (let i = 0; i < per; i++) {
            const t = r() * Math.PI * 2, s = 0.5 + r() * 0.7;
            const x = b.x + Math.cos(t) * (b.w / 2 + 0.2), z = b.z + Math.sin(t) * (b.d / 2 + 0.2);
            P(`rock${i % 3}`, 'rock', mtx(Math.max(b.x - b.w / 2 - 0.3, Math.min(b.x + b.w / 2 + 0.3, x)), bot + s * 0.3, Math.max(b.z - b.d / 2 - 0.3, Math.min(b.z + b.d / 2 + 0.3, z)), s, s * 0.8, s, 0, t, 0));
          }
        } else {
          const v = Math.floor(r() * 3);
          P(`rock${v}`, 'rock', mtx(b.x, b.y - b.h * 0.12, b.z, b.w * 0.62, b.h * 0.66, b.d * 0.62, 0, r() * 6, 0));
        }
        break;
      }
      case 'platform': {
        solids.push({ box: b, mat: 'stone', radius: 0.12 });
        P('box', 'trim', mtx(b.x, top - 0.14, b.z, b.w + 0.1, 0.16, b.d + 0.1));
        if (b.y < 4) {
          // floating island underside
          const R = Math.min(b.w, b.d) * 0.62;
          P('cone', 'island', mtx(b.x, bot, b.z, R, Math.max(6, R * 1.1), R, Math.PI, r() * 6, 0));
          P('rock0', 'rock', mtx(b.x, bot - R * 0.5, b.z, R * 0.7, R * 0.55, R * 0.7));
          for (let i = 0; i < 6; i++) { const t = (i / 6) * Math.PI * 2 + r(); P('cyl', 'leafC', mtx(b.x + Math.cos(t) * R * 0.85, bot - 0.8 - r(), b.z + Math.sin(t) * R * 0.85, 0.08, 1.6 + r() * 2, 0.08)); }
          P('box', 'grassTop', mtx(b.x, bot + 0.05, b.z, b.w + 0.3, 0.25, b.d + 0.3));
        } else {
          P('disc', 'glowGreen', mtx(b.x, bot - 0.05, b.z, b.w * 0.6, 0.05, b.d * 0.6));
        }
        break;
      }
      case 'pad': {
        P('disc', 'trim', mtx(b.x, b.y, b.z, b.w * 1.3, b.h, b.d * 1.3));
        P('disc', 'glowGreen', mtx(b.x, b.y + 0.06, b.z, b.w, b.h, b.d));
        break;
      }
      default: break;
    }
  }
  // tower banner
  for (const b of map.boxes) if (b.kind === 'stone' && b.h >= 6 && b.w <= 4.5) banners.push([b.x + b.w / 2, b.y + b.h / 2 + (b.h >= 8 ? 0.6 : 0), b.z + b.d / 2, 3]);
  return { parts, solids, banners };
}

function treeParts(map: MapDef): Part[] {
  const parts: Part[] = [];
  map.trees.forEach((t, i) => {
    const s = t.s, conifer = i % 3 === 0;
    parts.push({ geo: 'trunk', mat: 'trunk', m: mtx(t.x, 0, t.z, s * 1.1, 3.2 * s, s * 1.1) });
    if (conifer) {
      for (let k = 0; k < 3; k++) parts.push({ geo: 'cone', mat: k === 1 ? 'leafC' : 'leafA', m: mtx(t.x, (2.2 + k * 1.3) * s, t.z, (2.0 - k * 0.5) * s, 2.2 * s, (2.0 - k * 0.5) * s, 0, i + k, 0) });
    } else {
      parts.push({ geo: 'canopy', mat: 'leafA', m: mtx(t.x, 3.7 * s, t.z, 1.9 * s, 1.9 * s, 1.9 * s, 0, i, 0) });
      parts.push({ geo: 'canopy', mat: 'leafB', m: mtx(t.x + 0.9 * s, 4.4 * s, t.z - 0.4 * s, 1.2 * s, 1.2 * s, 1.2 * s) });
      parts.push({ geo: 'canopy', mat: 'leafC', m: mtx(t.x - 0.8 * s, 3.4 * s, t.z + 0.5 * s, 1.25 * s, 1.1 * s, 1.25 * s) });
    }
  });
  return parts;
}

// ---------- terrain ----------
const terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true });
function Terrain({ map }: { map: MapDef }) {
  const geo = useMemo(() => {
    const S = map.half * 2 + 200, N = Math.round(S / 2);
    const g = new THREE.PlaneGeometry(S, S, N, N);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    const col = new Float32Array(p.count * 3);
    const cA = new THREE.Color(C.grassA), cB = new THREE.Color(C.grassB), cC = new THREE.Color(C.grassC), cP = new THREE.Color(C.path), cD = new THREE.Color(C.grassDark), cBed = new THREE.Color('#7FA88A'), cAO = new THREE.Color('#4F7A3C');
    const paths = map.paths ?? [];
    const grid = new Map<string, typeof map.boxes>();
    for (const bx of map.boxes) {
      if (bx.y - bx.h / 2 > 0.6) continue;
      for (let gx = Math.floor((bx.x - bx.w / 2 - 2) / 8); gx <= Math.floor((bx.x + bx.w / 2 + 2) / 8); gx++) for (let gz = Math.floor((bx.z - bx.d / 2 - 2) / 8); gz <= Math.floor((bx.z + bx.d / 2 + 2) / 8); gz++) { const k = `${gx},${gz}`; if (!grid.has(k)) grid.set(k, []); grid.get(k)!.push(bx); }
    }
    const segD = (x: number, z: number, [ax, az, bx, bz]: [number, number, number, number]) => { const dx = bx - ax, dz = bz - az; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - ax - dx * t, z - az - dz * t); };
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const n = fbm(x * 0.035, z * 0.035);
      c.copy(cA).lerp(n > 0.55 ? cC : cB, Math.abs(n - 0.5) * 1.6);
      let y = 0;
      const out = Math.max(Math.abs(x), Math.abs(z)) - (map.half + 3);
      if (out > 0) {
        const k = Math.min(1, out / 30);
        y = k * k * (8 + fbm(x * 0.02 + 7, z * 0.02) * 26);
        c.lerp(cD, Math.min(0.6, k));
      } else {
        let pd = 99;
        for (const s of paths) pd = Math.min(pd, segD(x, z, s));
        const pm = 1 - THREE.MathUtils.smoothstep(pd + (vnoise(x * 0.4, z * 0.4) - 0.5) * 0.8, 1.0, 2.2);
        c.lerp(cP, pm * 0.85);
        if (map.water) {
          const wd = Math.abs(x - map.water.x) - map.water.w / 2;
          if (wd < 0.8) { y = -0.9 * THREE.MathUtils.smoothstep(-wd, -0.8, 1.5); c.lerp(cBed, 0.6); }
        }
      }
      // baked AO: darken ground hugging walls, rocks and trunks
      let ao = 0;
      for (const b of grid.get(`${Math.floor(x / 8)},${Math.floor(z / 8)}`) ?? []) {
        const dx = Math.max(Math.abs(x - b.x) - b.w / 2, 0), dz = Math.max(Math.abs(z - b.z) - b.d / 2, 0);
        const dd = Math.hypot(dx, dz);
        const reach = b.kind === 'trunk' ? 1.6 : 1.3;
        if (dd < reach) ao = Math.max(ao, (1 - dd / reach) * (b.kind === 'trunk' ? 0.35 : 0.45));
      }
      if (ao > 0) c.lerp(cAO, ao);
      p.setY(i, y);
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  }, [map]);
  return <mesh geometry={geo} material={terrainMat} receiveShadow />;
}

function Water({ map }: { map: MapDef }) {
  const mat = useMemo(() => {
    const m = new THREE.MeshToonMaterial({ color: C.water, gradientMap: toonRamp, transparent: true, opacity: 0.82 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = globalUniforms.uTime;
      sh.vertexShader = 'varying vec3 vW;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vW = (modelMatrix * vec4(transformed,1.0)).xyz;');
      sh.fragmentShader = 'uniform float uTime; varying vec3 vW;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float r = sin(vW.z * 0.9 + uTime * 2.2 + sin(vW.x * 1.3) * 1.5) * sin(vW.z * 0.35 - uTime * 1.1 + vW.x * 0.6);
        float bands = smoothstep(0.78, 0.92, r);
        float edge = smoothstep(${(map.water!.w / 2 - 0.9).toFixed(2)}, ${(map.water!.w / 2).toFixed(2)}, abs(vW.x - ${map.water!.x.toFixed(2)}));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.98, 0.94), clamp(bands * 0.55 + edge * 0.7, 0.0, 1.0));`);
    };
    return m;
  }, [map]);
  const w = map.water!;
  return <mesh rotation={[-Math.PI / 2, 0, 0]} position={[w.x, 0.28, w.z]} material={mat}><planeGeometry args={[w.w + 1.2, w.d, 1, 1]} /></mesh>;
}

function Grass({ map }: { map: MapDef }) {
  const [count, setCount] = useState(Q(settings.get().quality).grass);
  useEffect(() => settings.sub((s) => setCount(Q(s.quality).grass)), []);
  const { geo, mat, mats } = useMemo(() => {
    // 3 crossed tapered blades
    const pos: number[] = [], col: number[] = [];
    const dark = new THREE.Color('#7DBB52'), tip = new THREE.Color(C.grassC);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI, ca = Math.cos(a) * 0.07, sa = Math.sin(a) * 0.07, lean = (k - 1) * 0.07;
      pos.push(-ca, 0, -sa, ca, 0, sa, lean, 0.32 + k * 0.05, 0);
      col.push(dark.r, dark.g, dark.b, dark.r, dark.g, dark.b, tip.r, tip.g, tip.b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    addWind(m, 0.18);
    const r = rng(7);
    const list: THREE.Matrix4[] = [];
    const blocked = (x: number, z: number) => map.boxes.some((b) => b.kind !== 'trunk' && Math.abs(b.x - x) < b.w / 2 + 0.3 && Math.abs(b.z - z) < b.d / 2 + 0.3 && b.y - b.h / 2 < 0.5) || (map.water && Math.abs(x - map.water.x) < map.water.w / 2 + 0.6);
    let tries = 0;
    while (list.length < 15000 && tries++ < 90000) {
      // cluster around patches
      const cx = (r() * 2 - 1) * (map.half - 1), cz = (r() * 2 - 1) * (map.half - 1);
      if (fbm(cx * 0.05, cz * 0.05) < 0.4 || Math.hypot(cx, cz) < 7) continue;
      const clump = 6 + Math.floor(r() * 10);
      for (let k = 0; k < clump; k++) {
        const x = cx + (r() - 0.5) * 2.6, z = cz + (r() - 0.5) * 2.6;
        if (blocked(x, z)) continue;
        const s = 0.75 + r() * 0.6;
        list.push(mtx(x, 0, z, s * 1.4, s * (0.7 + r() * 0.6), s * 1.4, 0, r() * 6, 0));
      }
    }
    return { geo: g, mat: m, mats: list };
  }, [map]);
  const ref = useRef<THREE.InstancedMesh>(null!);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const n = Math.min(count, mats.length);
    for (let i = 0; i < n; i++) ref.current.setMatrixAt(i, mats[i]);
    ref.current.count = n;
    ref.current.instanceMatrix.needsUpdate = true;
    ref.current.computeBoundingSphere();
  }, [count, mats]);
  if (!count) return null;
  return <instancedMesh key={count} ref={ref} args={[geo, mat, Math.max(1, Math.min(count, mats.length))]} receiveShadow />;
}

function Flowers({ map }: { map: MapDef }) {
  const parts = useMemo(() => {
    const r = rng(23), out: Part[] = [];
    for (let i = 0; i < 1100; i++) {
      const x = (r() * 2 - 1) * (map.half - 2), z = (r() * 2 - 1) * (map.half - 2);
      if (fbm(x * 0.05 + 3, z * 0.05) < 0.5 || (map.water && Math.abs(x - map.water.x) < map.water.w / 2 + 1) || Math.hypot(x, z) < 8) continue;
      if (map.boxes.some((b) => Math.abs(b.x - x) < b.w / 2 + 0.3 && Math.abs(b.z - z) < b.d / 2 + 0.3)) continue;
      out.push({ geo: 'flower', mat: i % 4 ? 'flower' : 'glowGreen', m: mtx(x, 0.25, z, 1, 1, 1) });
    }
    return out;
  }, [map]);
  return <Batches parts={parts} />;
}

const tileTex = (() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#F3F6F2'; c.fillRect(0, 0, 128, 128);
  c.fillStyle = '#E2E9DD'; c.fillRect(0, 0, 64, 64); c.fillRect(64, 64, 64, 64);
  c.strokeStyle = '#C9D3C3'; c.lineWidth = 3; c.strokeRect(0, 0, 128, 128); c.beginPath(); c.moveTo(64, 0); c.lineTo(64, 128); c.moveTo(0, 64); c.lineTo(128, 64); c.stroke();
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
})();
// big rounded structural boxes (individual meshes keep bevels correct)
function Solids({ solids }: { solids: { box: Box; mat: string; radius: number }[] }) {
  const items = useMemo(() => solids.map(({ box: b, mat, radius }) => {
    const g = new RoundedBoxGeometry(b.w, b.h, b.d, 2, Math.min(radius, b.h / 2 - 0.01, b.w / 2 - 0.01, b.d / 2 - 0.01));
    const m = mat === 'rockSide' ? toon(C.rock) : MAT[mat]();
    return { g, m, p: [b.x, b.y, b.z] as [number, number, number] };
  }), [solids]);
  const tiles = useMemo(() => solids.filter((x) => x.box.kind === 'platform' || (x.box.kind === 'stone' && x.box.w >= 6 && x.box.h <= 1.2)).map(({ box: b }) => {
    const t = tileTex.clone(); t.needsUpdate = true; t.repeat.set(b.w / 2.5, b.d / 2.5);
    return { b, m: new THREE.MeshToonMaterial({ map: t, gradientMap: toonRamp, polygonOffset: true, polygonOffsetFactor: -2 }) };
  }), [solids]);
  return (
    <>
      {items.map((it, i) => <mesh key={i} geometry={it.g} material={it.m} position={it.p} castShadow receiveShadow />)}
      {tiles.map(({ b, m }, i) => <mesh key={`t${i}`} material={m} position={[b.x, b.y + b.h / 2 + 0.004, b.z]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[b.w - 0.5, b.d - 0.5]} /></mesh>)}
    </>
  );
}

function Banners({ list }: { list: [number, number, number, number][] }) {
  const { geo, mat } = useMemo(() => {
    const g = new THREE.PlaneGeometry(1.4, 0.9, 8, 4).translate(0.7, 0, 0);
    const m = new THREE.MeshToonMaterial({ color: PALETTE.green, gradientMap: toonRamp, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = globalUniforms.uTime;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.z += sin(position.x * 3.0 - uTime * 6.0) * 0.12 * position.x;');
    };
    return { geo: g, mat: m };
  }, []);
  return (
    <>
      {list.map(([x, y, z, h], i) => (
        <group key={i} position={[x, y, z]}>
          <mesh material={toon(PALETTE.dark)} position={[0, h / 2, 0]} castShadow><cylinderGeometry args={[0.05, 0.05, h, 6]} /></mesh>
          <mesh geometry={geo} material={mat} position={[0.05, h - 0.5, 0]} castShadow />
        </group>
      ))}
    </>
  );
}

// ---------- sky, clouds, backdrop ----------
function Sky({ ground }: { ground: boolean }) {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(ground ? '#CDEBD3' : '#C8E8DC') }, mid: { value: new THREE.Color('#EEF7EC') }, bottom: { value: new THREE.Color(ground ? '#F3F6F2' : '#FFFFFF') }, sun: { value: new THREE.Vector3(0.55, 0.62, 0.35).normalize() } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; uniform vec3 sun; varying vec3 vD;
      void main(){ float h = vD.y; vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.55, h)) : mix(mid, bottom, smoothstep(0.0, -0.3, h));
      float s = max(dot(normalize(vD), sun), 0.0); c += vec3(1.0, 1.0, 0.95) * (pow(s, 600.0) * 1.2 + pow(s, 12.0) * 0.18);
      gl_FragColor = vec4(c, 1.0); }`,
  }), [ground]);
  const ref = useRef<THREE.Mesh>(null!);
  useFrame(({ camera }) => ref.current?.position.copy(camera.position));
  return <mesh ref={ref} material={mat} renderOrder={-10} frustumCulled={false}><sphereGeometry args={[350, 32, 16]} /></mesh>;
}

function Clouds({ y, spread, count, below }: { y: number; spread: number; count: number; below?: boolean }) {
  const g = useRef<THREE.Group>(null!);
  const clouds = useMemo(() => {
    const r = rng(below ? 5 : 11);
    return Array.from({ length: count }, () => ({ x: (r() * 2 - 1) * spread, y: y + r() * 20 * (below ? -1 : 1), z: (r() * 2 - 1) * spread, s: 4 + r() * 6, v: 0.4 + r() * 0.8, puffs: Array.from({ length: 5 }, (_, k) => [(k - 2) * 1.2 + r(), r() * 0.8, r() * 1.2 - 0.6, 0.8 + r() * 0.7] as const) }));
  }, [y, spread, count, below]);
  const m = useMemo(() => toon(PALETTE.white, { emissive: PALETTE.white, ei: 0.35 }), []);
  const geo = useMemo(() => new THREE.IcosahedronGeometry(1, 2), []);
  useFrame((_, dt) => { g.current?.children.forEach((c, i) => { c.position.x += clouds[i].v * dt; if (c.position.x > spread) c.position.x = -spread; }); });
  return (
    <group ref={g}>
      {clouds.map((c, i) => (
        <group key={i} position={[c.x, c.y, c.z]} scale={c.s}>
          {c.puffs.map(([px, py, pz, ps], k) => <mesh key={k} geometry={geo} material={m} position={[px, py, pz]} scale={[ps * 1.3, ps * 0.8, ps]} />)}
        </group>
      ))}
    </group>
  );
}

function Mountains() {
  const parts = useMemo(() => {
    const r = rng(77), out: Part[] = [];
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + r() * 0.2, d = 235 + r() * 40, h = 30 + r() * 45, w = 25 + r() * 25;
      out.push({ geo: 'cone', mat: 'stoneShade', m: mtx(Math.cos(a) * d, -2, Math.sin(a) * d, w, h, w, 0, r() * 6, 0) });
      out.push({ geo: 'cone', mat: 'white', m: mtx(Math.cos(a) * d, -2 + h * 0.7, Math.sin(a) * d, w * 0.31, h * 0.31, w * 0.31, 0, r() * 6, 0) });
    }
    return out;
  }, []);
  return <Batches parts={parts} />;
}

function DistantIslands() {
  const parts = useMemo(() => {
    const r = rng(31), out: Part[] = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + r(), d = 60 + r() * 50, y = -10 + r() * 25, s = 4 + r() * 6;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      out.push({ geo: 'cone', mat: 'island', m: mtx(x, y, z, s, s * 1.6, s, Math.PI, 0, 0) });
      out.push({ geo: 'rbox', mat: 'grassTop', m: mtx(x, y + 0.3, z, s * 1.7, 0.6, s * 1.7) });
      if (i % 2) out.push({ geo: 'canopy', mat: 'leafA', m: mtx(x, y + 2, z, 1.5, 1.5, 1.5) });
    }
    return out;
  }, []);
  return <Batches parts={parts} />;
}

function Crystals() {
  const g = useRef<THREE.Group>(null!);
  useFrame(({ clock }) => { g.current?.children.forEach((c, i) => { c.rotation.y = clock.elapsedTime * 0.8 + i; c.position.y = 8 + Math.sin(clock.elapsedTime * 1.2 + i) * 0.4; }); });
  return (
    <group ref={g}>
      {[[5, 5], [-5, -5], [-5, 5], [5, -5]].map(([x, z], i) => (
        <mesh key={i} position={[x * 1.6, 8, z * 1.6]} material={toon(PALETTE.green, { emissive: PALETTE.green, ei: 0.7 })} castShadow><octahedronGeometry args={[0.6, 0]} /></mesh>
      ))}
    </group>
  );
}

function PadPulses({ map }: { map: MapDef }) {
  const pads = map.boxes.filter((b) => b.kind === 'pad');
  const g = useRef<THREE.Group>(null!);
  useFrame(({ clock }) => g.current?.children.forEach((c, i) => { const k = (clock.elapsedTime * 0.9 + i * 0.17) % 1; c.scale.setScalar(0.6 + k * 1.2); ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - k; c.position.y = pads[i].y + 0.15 + k * 1.2; }));
  return (
    <group ref={g}>
      {pads.map((p, i) => (
        <mesh key={i} position={[p.x, p.y + 0.15, p.z]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.7, 0.9, 32]} />
          <meshBasicMaterial color={PALETTE.green} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

// ---------- gameplay overlays ----------
const RARITY_COLOR = [PALETTE.off, PALETTE.green, PALETTE.dark, PALETTE.white];
function GroundWeapons() {
  const g = useRef<THREE.Group>(null!);
  const [, setN] = useState(0);
  useEffect(() => {
    let last = '';
    const t = setInterval(() => {
      const k = latest()?.weapons.map((w) => `${w.id}${w.fall ? 'f' : ''}`).join(',') ?? '';
      if (k !== last) { last = k; setN((x) => x + 1); }
    }, 200);
    return () => clearInterval(t);
  }, []);
  const s = latest();
  const models = useRef(new Map<number, THREE.Object3D>());
  useFrame(({ clock }) => {
    const ws = latest()?.weapons ?? [];
    g.current?.children.forEach((c, i) => {
      const w = ws.find((x) => x.id === c.userData.id);
      if (w) c.position.set(w.x, w.y, w.z);
      const m = c.children[0];
      if (m) { m.rotation.y = clock.elapsedTime * 1.4 + i; m.position.y = 0.55 + Math.sin(clock.elapsedTime * 2 + i) * 0.1; }
    });
  });
  return (
    <group ref={g}>
      {(s?.weapons ?? []).map((w) => {
        let model = models.current.get(w.id);
        if (!model) { model = new THREE.Group(); const p = createPickup(w.w, w.r); if (p) { p.rotation.z = Math.PI * 0.62; p.position.y = 0.2; model.add(p); } models.current.set(w.id, model); }
        const col = RARITY_COLOR[w.r] ?? PALETTE.off;
        const beamH = [2.4, 3.6, 5, 9][w.r] ?? 2.4;
        return (
          <group key={w.id} position={[w.x, w.y, w.z]} userData={{ id: w.id }}>
            <primitive object={model} />
            <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[0.5, 0.68, 40]} /><meshBasicMaterial color={col} transparent opacity={0.95} toneMapped={false} /></mesh>
            {w.r >= 2 && <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[0.78, 0.84, 40]} /><meshBasicMaterial color={w.r === 3 ? PALETTE.green : PALETTE.white} transparent opacity={0.8} toneMapped={false} /></mesh>}
            <mesh position={[0, beamH / 2, 0]}><cylinderGeometry args={[0.16 + w.r * 0.05, 0.3 + w.r * 0.06, beamH, 12, 1, true]} /><meshBasicMaterial color={w.r === 2 ? PALETTE.green : col} transparent opacity={0.14 + w.r * 0.05} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} /></mesh>
            {w.fall && (
              <group position={[0, 1.4, 0]}>
                <mesh material={toon(PALETTE.dark)}><boxGeometry args={[1.2, 0.9, 1.2]} /></mesh>
                <mesh material={toon(PALETTE.green, { emissive: PALETTE.green, ei: 0.5 })}><boxGeometry args={[1.25, 0.18, 1.25]} /></mesh>
                <mesh position={[0, 2.2, 0]} material={toon(PALETTE.white, { side: THREE.DoubleSide })}><sphereGeometry args={[1.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
              </group>
            )}
          </group>
        );
      })}
    </group>
  );
}

/** Health orbs and healing springs (comeback tools). */
function Pickups() {
  const g = useRef<THREE.Group>(null!);
  const sp = useRef<THREE.Group>(null!);
  const orbGeo = useMemo(() => new THREE.IcosahedronGeometry(0.28, 2), []);
  const orbMat = useMemo(() => toon(PALETTE.green, { emissive: PALETTE.green, ei: 1.1 }), []);
  useFrame(({ clock }) => {
    const s = latest();
    const orbs = s?.orbs ?? [];
    const kids = g.current.children;
    while (kids.length < orbs.length) { const m = new THREE.Mesh(orbGeo, orbMat); const ring = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.44, 24), new THREE.MeshBasicMaterial({ color: PALETTE.white, transparent: true, opacity: 0.8, toneMapped: false, side: THREE.DoubleSide })); m.add(ring); g.current.add(m); }
    kids.forEach((m, i) => {
      const o = orbs[i];
      m.visible = !!o;
      if (!o) return;
      m.position.set(o.x, o.y + 0.25 + Math.sin(clock.elapsedTime * 3 + i) * 0.15, o.z);
      m.rotation.y = clock.elapsedTime * 2;
      const ring = m.children[0]; ring.rotation.x = clock.elapsedTime * 1.5;
    });
    const areas = s?.areas ?? [];
    sp.current.children.forEach((c, i) => {
      const a = areas[i];
      c.visible = !!a;
      if (!a) return;
      c.position.set(a.x, 0.06, a.z);
      const k = (clock.elapsedTime * 0.6 + i * 0.3) % 1;
      c.children[1].scale.setScalar(0.3 + k * 0.7);
      ((c.children[1] as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - k;
    });
  });
  return (
    <>
      <group ref={g} />
      <group ref={sp}>
        {[0, 1, 2].map((i) => (
          <group key={i} visible={false}>
            <mesh rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[4.5, 48]} /><meshBasicMaterial color={PALETTE.green} transparent opacity={0.3} depthWrite={false} toneMapped={false} /></mesh>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}><ringGeometry args={[4.2, 4.5, 48]} /><meshBasicMaterial color={PALETTE.white} transparent depthWrite={false} toneMapped={false} /></mesh>
            <mesh position={[0, 3, 0]}><cylinderGeometry args={[4.5, 4.5, 6, 48, 1, true]} /><meshBasicMaterial color={PALETTE.green} transparent opacity={0.08} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} /></mesh>
          </group>
        ))}
      </group>
    </>
  );
}

function Zone() {
  const ref = useRef<THREE.Mesh>(null!);
  const ring = useRef<THREE.Mesh>(null!);
  const mat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uTime: globalUniforms.uTime, uColor: { value: new THREE.Color(PALETTE.green) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
      void main(){ float stripes = smoothstep(0.46, 0.5, fract(vUv.x * 90.0 - uTime * 0.25)) * (1.0 - smoothstep(0.46, 0.5, fract(vUv.x * 90.0 - uTime * 0.25) - 0.08));
      float fade = pow(1.0 - vUv.y, 2.2);
      float edge = 1.0 - smoothstep(0.0, 0.05, vUv.y);
      gl_FragColor = vec4(mix(uColor, vec3(1.0), stripes * 0.5), fade * 0.22 + stripes * fade * 0.06 + edge * 0.35); }`,
  }), []);
  useFrame(() => {
    const z = latest()?.zone;
    if (!ref.current) return;
    ref.current.visible = ring.current.visible = !!z;
    if (z) { ref.current.position.set(z.x, 20, z.z); ref.current.scale.set(z.r, 1, z.r); ring.current.position.set(z.x, 0.08, z.z); ring.current.scale.set(z.next, z.next, 1); }
  });
  return (
    <>
      <mesh ref={ref} material={mat}><cylinderGeometry args={[1, 1, 40, 128, 1, true]} /></mesh>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[0.985, 1, 128]} /><meshBasicMaterial color={PALETTE.white} transparent opacity={0.6} toneMapped={false} /></mesh>
    </>
  );
}

function Animator() {
  useFrame((_, dt) => { globalUniforms.uTime.value += dt; });
  return null;
}

export function World({ map }: { map: MapDef }) {
  const { parts, solids, banners } = useMemo(() => buildParts(map), [map]);
  const trees = useMemo(() => treeParts(map), [map]);
  return (
    <group>
      <Animator />
      <Sky ground={map.ground} />
      {map.ground ? (
        <>
          <Terrain map={map} />
          {map.water && <Water map={map} />}
          <Grass map={map} />
          <Flowers map={map} />
          <Mountains />
          <Clouds y={75} spread={280} count={24} />
          {[[0, map.half + 1, map.half * 2 + 4, 2], [0, -map.half - 1, map.half * 2 + 4, 2], [map.half + 1, 0, 2, map.half * 2], [-map.half - 1, 0, 2, map.half * 2]].map(([x, z, w, d], i) => (
            <mesh key={i} position={[x, 1.1, z]} castShadow receiveShadow material={toon(C.grassDark)} geometry={new RoundedBoxGeometry(w, 2.2, d, 2, 0.5)} />
          ))}
        </>
      ) : (
        <>
          <Clouds y={-22} spread={120} count={22} below />
          <Clouds y={45} spread={140} count={8} />
          <DistantIslands />
          <Crystals />
          <PadPulses map={map} />
        </>
      )}
      <Solids solids={solids} />
      <Batches parts={parts} />
      <Batches parts={trees} />
      <Banners list={banners} />
      <GroundWeapons />
      <Pickups />
      <Zone />
    </group>
  );
}
