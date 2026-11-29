// Loads the rigged CC0 character models (KayKit Adventurers, Kay Lousberg), shared animation clips and weapons.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// outline hulls need smooth (welded) normals or they crack at hard edges
const hullCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
function hullGeo(g: THREE.BufferGeometry) {
  let h = hullCache.get(g);
  if (!h) {
    const c = g.clone();
    for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'skinIndex' && k !== 'skinWeight') c.deleteAttribute(k);
    h = mergeVertices(c, 1e-3);
    h.computeVertexNormals();
    hullCache.set(g, h);
  }
  return h;
}
import type { WeaponId } from '../../../shared/constants';
import type { Cosmetics } from '../../../shared/types';
import { PALETTE, addRim, outlineMaterial, remapTexture, toon, toonRamp } from './materials';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export const CHARACTER_FILES = ['rogue', 'knight', 'mage', 'barbarian', 'rogue_hooded'] as const;
export const CHARACTER_NAMES = ['Aoi', 'Takeshi', 'Mika', 'Goro', 'Kage'];
const WEAPON_FILES = ['sword_1handed', 'dagger', 'staff', 'axe_2handed', 'sword_2handed', 'axe_1handed'] as const;
// Model URLs: plain asset files in the server build; inlined data URLs in the standalone artifact build.
const MODEL_URLS = import.meta.glob('../models/*.glb', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const modelUrl = (f: string) => MODEL_URLS[`../models/${f}.glb`];
function dataUrlToBuffer(u: string) {
  const b64 = u.slice(u.indexOf(',') + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

interface Loaded { chars: GLTF[]; heights: number[]; clips: Map<string, THREE.AnimationClip>; weapons: Map<string, THREE.Object3D> }
let loaded: Loaded | null = null;
let loading: Promise<Loaded> | null = null;
let progress = 0;
const progSubs = new Set<(p: number) => void>();
export const onProgress = (f: (p: number) => void) => { progSubs.add(f); f(progress); return () => { progSubs.delete(f); }; };
export const assetsReady = () => loaded;

export function loadAssets(): Promise<Loaded> {
  if (loading) return loading;
  const loader = new GLTFLoader();
  const files = ['anims', ...CHARACTER_FILES, ...WEAPON_FILES];
  const bytes = new Map<string, [number, number]>();
  const bump = () => {
    let a = 0, b = 0;
    for (const [x, y] of bytes.values()) { a += x; b += y || 1; }
    progress = Math.min(0.99, a / Math.max(b, 1)) * (bytes.size / files.length);
    progSubs.forEach((f) => f(progress));
  };
  const get = (f: string): Promise<GLTF> => {
    const u = modelUrl(f);
    if (u.startsWith('data:')) {
      return new Promise((res, rej) => setTimeout(() => {
        try { loader.parse(dataUrlToBuffer(u), '', (g) => { bytes.set(f, [1, 1]); bump(); res(g); }, rej); } catch (e) { rej(e); }
      }, 0));
    }
    return loader.loadAsync(u, (e) => { bytes.set(f, [e.loaded, e.total]); bump(); });
  };
  loading = Promise.all(files.map(get)).then((g) => {
    const [anims, ...rest] = g;
    const chars = rest.slice(0, CHARACTER_FILES.length);
    const wpn = rest.slice(CHARACTER_FILES.length);
    const clips = new Map<string, THREE.AnimationClip>();
    for (const c of anims.animations) clips.set(c.name, c);
    const heights = chars.map((c) => { const b = new THREE.Box3().setFromObject(c.scene); return b.max.y - b.min.y; });
    const weapons = new Map<string, THREE.Object3D>();
    WEAPON_FILES.forEach((n, i) => weapons.set(n, wpn[i].scene));
    loaded = { chars, heights, clips, weapons };
    progress = 1; progSubs.forEach((f) => f(1));
    return loaded;
  });
  return loading;
}

const HAND_PROPS = /Sword|Shield|Axe|Mug|Spellbook|Wand|Staff|Crossbow|Knife|Throwable/;

export interface CharacterInstance {
  root: THREE.Group; // faces -Z, feet at y=0, ~1.85m tall
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  handR: THREE.Object3D;
  handL: THREE.Object3D;
  materials: THREE.MeshToonMaterial[];
  bones: THREE.Bone[];
  outlines: THREE.Object3D[];
}

/** Builds one animated fighter instance with palette-remapped toon materials and optional outlines. */
export function createCharacter(cos: Cosmetics, outline: boolean): CharacterInstance {
  const L = loaded!;
  const idx = cos.character % L.chars.length;
  const model = skeletonClone(L.chars[idx].scene);
  const scale = 1.85 / L.heights[idx];
  model.scale.setScalar(scale);
  model.rotation.y = Math.PI; // glTF faces +Z, the game faces -Z
  const root = new THREE.Group();
  root.add(model);
  const materials: THREE.MeshToonMaterial[] = [];
  const matMap = new Map<THREE.Material, THREE.MeshToonMaterial>();
  const outlines: THREE.Object3D[] = [];
  let handR: THREE.Object3D = model, handL: THREE.Object3D = model;
  const bones: THREE.Bone[] = [];
  model.traverse((o) => {
    // GLTFLoader sanitizes node names ('handslot.r' -> 'handslotr')
    if (o.name === 'handslot.r' || o.name === 'handslotr') handR = o;
    if (o.name === 'handslot.l' || o.name === 'handslotl') handL = o;
    if ((o as THREE.Bone).isBone) bones.push(o as THREE.Bone);
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (HAND_PROPS.test(mesh.name) && (mesh.parent?.name.startsWith('handslot') || mesh.name.includes('Offhand'))) { mesh.visible = false; return; }
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    const src = mesh.material as THREE.MeshStandardMaterial;
    let m = matMap.get(src);
    if (!m) {
      m = new THREE.MeshToonMaterial({ gradientMap: toonRamp, color: '#ffffff' });
      if (src.map) m.map = remapTexture(src.map, cos.primary, cos.accent);
      else m.color.set(cos.primary);
      addRim(m, PALETTE.white, 0.28);
      matMap.set(src, m);
      materials.push(m);
    }
    mesh.material = m;
    if (outline) {
      const hull = (mesh as THREE.SkinnedMesh).isSkinnedMesh
        ? new THREE.SkinnedMesh(hullGeo(mesh.geometry), outlineMaterial(0.018 / scale))
        : new THREE.Mesh(hullGeo(mesh.geometry), outlineMaterial(0.018 / scale));
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) (hull as unknown as THREE.SkinnedMesh).bind((mesh as THREE.SkinnedMesh).skeleton, (mesh as THREE.SkinnedMesh).bindMatrix);
      hull.frustumCulled = false;
      outlines.push(hull);
      (hull as any).__parent = mesh;
    }
  });
  for (const h of outlines) (h as any).__parent.add(h);
  // outline hull must sit at the same transform as its mesh
  for (const h of outlines) { h.position.set(0, 0, 0); h.rotation.set(0, 0, 0); h.scale.set(1, 1, 1); }
  const mixer = new THREE.AnimationMixer(model);
  return { root, model, mixer, handR, handL, materials, bones, outlines };
}

/** A ghost copy of a character used for dash afterimages (pose copied on spawn). */
export function createGhost(cos: Cosmetics) {
  const L = loaded!;
  const idx = cos.character % L.chars.length;
  const model = skeletonClone(L.chars[idx].scene);
  model.scale.setScalar(1.85 / L.heights[idx]);
  model.rotation.y = Math.PI;
  const mat = new THREE.MeshBasicMaterial({ color: PALETTE.green, transparent: true, opacity: 0.4, depthWrite: false });
  const bones: THREE.Bone[] = [];
  model.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.push(o as THREE.Bone);
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) { mesh.material = mat; mesh.frustumCulled = false; if (HAND_PROPS.test(mesh.name)) mesh.visible = false; }
  });
  const root = new THREE.Group();
  root.add(model);
  return { root, bones, mat };
}

export const clip = (name: string) => loaded?.clips.get(name);

// ---------------- Weapons ----------------
const G = PALETTE;
const box = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); return o; };
const cyl = (r0: number, r1: number, h: number, m: THREE.Material, y = 0, seg = 10) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), m); o.position.y = y; return o; };

function remapWeapon(src: THREE.Object3D, primary: string, accent: string, glow?: string) {
  const o = src.clone(true);
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    if (!m.isMesh) return;
    const sm = m.material as THREE.MeshStandardMaterial;
    const t = new THREE.MeshToonMaterial({ gradientMap: toonRamp });
    if (sm.map) t.map = remapTexture(sm.map, primary, accent);
    if (glow) { t.emissive = new THREE.Color(glow); t.emissiveIntensity = 0.25; }
    m.material = t;
  });
  return o;
}

function buildHammer() {
  const g = new THREE.Group();
  g.add(cyl(0.035, 0.045, 1.05, toon('#5B4630'), 0.42));
  for (let i = 0; i < 4; i++) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.014, 6, 12), toon(G.dark)); w.rotation.x = Math.PI / 2; w.position.y = 0.05 + i * 0.07; g.add(w); }
  const head = cyl(0.2, 0.2, 0.5, toon(G.off), 0, 8); head.rotation.z = Math.PI / 2; head.position.y = 1.0; g.add(head);
  for (const s of [-1, 1]) { const cap = cyl(0.22, 0.22, 0.06, toon(G.green, { emissive: G.green, ei: 0.25 }), 0, 8); cap.rotation.z = Math.PI / 2; cap.position.set(s * 0.27, 1.0, 0); g.add(cap); }
  const band = cyl(0.205, 0.205, 0.12, toon(G.dark), 0, 8); band.rotation.z = Math.PI / 2; band.position.y = 1.0; g.add(band);
  const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), toon(G.green)); pommel.position.y = -0.1; g.add(pommel);
  return g;
}
function buildSpear() {
  const g = new THREE.Group();
  g.add(cyl(0.032, 0.036, 2.3, toon('#5B4630'), 0.5));
  for (const y of [-0.3, 0.2, 1.5]) g.add(cyl(0.045, 0.045, 0.08, toon(G.dark), y));
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.5, 4), toon(G.off)); head.position.y = 1.9; head.scale.z = 0.35; g.add(head);
  const edge = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.36, 4), toon(G.green, { emissive: G.green, ei: 0.4 })); edge.position.y = 1.95; edge.scale.z = 0.5; g.add(edge);
  g.add(box(0.26, 0.05, 0.05, toon(G.green), 0, 1.65));
  return g;
}
function buildScythe() {
  const g = new THREE.Group();
  g.add(cyl(0.035, 0.04, 2.0, toon(G.dark), 0.45));
  const blade = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.06, 6, 24, 2.1), toon(G.off)); blade.scale.set(1, 1, 0.25); blade.position.set(-0.6, 1.35, 0); blade.rotation.z = 0.15; g.add(blade);
  const edge = new THREE.Mesh(new THREE.TorusGeometry(0.63, 0.018, 4, 24, 2.0), toon(G.green, { emissive: G.green, ei: 0.6 })); edge.position.set(-0.6, 1.35, 0); edge.rotation.z = 0.15; g.add(edge);
  g.add(box(0.14, 0.14, 0.14, toon(G.green), 0, 1.45));
  return g;
}
function buildGauntlet() {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.26, 0.24, 2, 0.05), toon(G.dark)); m.position.y = -0.02; g.add(m);
  for (let i = 0; i < 3; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.12, 5), toon(G.green, { emissive: G.green, ei: 0.5 })); c.position.set(-0.07 + i * 0.07, -0.02, -0.14); c.rotation.x = -Math.PI / 2; g.add(c); }
  g.add(box(0.26, 0.05, 0.26, toon(G.green), 0, 0.12));
  return g;
}
function buildRapier() {
  const g = new THREE.Group();
  g.add(cyl(0.025, 0.025, 0.24, toon(G.dark), 0.02));
  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon(G.white)); bell.position.y = 0.15; bell.rotation.x = Math.PI; g.add(bell);
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.012, 6, 16, Math.PI), toon(G.green)); bow.position.set(0, 0.03, 0.02); bow.rotation.y = Math.PI / 2; g.add(bow);
  g.add(cyl(0.012, 0.006, 1.15, toon(G.off), 0.75, 6));
  return g;
}
function buildMace() {
  const g = new THREE.Group();
  g.add(cyl(0.035, 0.04, 0.85, toon('#5B4630'), 0.3));
  g.add(cyl(0.05, 0.05, 0.1, toon(G.dark), 0.62));
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 1), toon(G.off)); head.position.y = 0.82; g.add(head);
  const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0, 0.7, 0.7], [0, 0.7, -0.7]];
  for (const [x, y, z] of dirs) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.14, 5), toon(G.green)); c.position.set(x * 0.19, 0.82 + y * 0.19, z * 0.19); c.lookAt(x * 10, 0.82 + y * 10, z * 10); c.rotateX(Math.PI / 2); g.add(c); }
  return g;
}
function buildFan() {
  const g = new THREE.Group();
  const leaf = new THREE.Mesh(new THREE.CircleGeometry(0.46, 14, Math.PI / 2 - 0.95, 1.9), toon(G.green, { side: THREE.DoubleSide, emissive: G.green, ei: 0.15 }));
  leaf.position.y = 0.02; g.add(leaf);
  const inner = new THREE.Mesh(new THREE.CircleGeometry(0.2, 10, Math.PI / 2 - 0.95, 1.9), toon(G.white, { side: THREE.DoubleSide })); inner.position.set(0, 0.02, 0.002); g.add(inner);
  for (let i = 0; i <= 6; i++) { const a = Math.PI / 2 - 0.95 + (i / 6) * 1.9; const rib = box(0.012, 0.46, 0.012, toon(G.dark), Math.cos(a) * 0.23, 0.02 + Math.sin(a) * 0.23, 0.004, 0, 0, a - Math.PI / 2); g.add(rib); }
  g.rotation.x = Math.PI / 2;
  const w = new THREE.Group(); w.add(g); return w;
}
function buildSickle() {
  const g = new THREE.Group();
  g.add(cyl(0.03, 0.035, 0.45, toon('#5B4630'), 0.12));
  const blade = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 5, 16, 2.2), toon(G.off)); blade.scale.z = 0.3; blade.position.set(-0.2, 0.36, 0); g.add(blade);
  for (let i = 0; i < 6; i++) { const l = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.01, 4, 8), toon(G.dark)); l.position.set(0.02 * i, -0.12 - i * 0.07, 0); l.rotation.y = i % 2 ? Math.PI / 2 : 0; g.add(l); }
  const wt = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), toon(G.green, { emissive: G.green, ei: 0.4 })); wt.position.set(0.13, -0.56, 0); g.add(wt);
  return g;
}
function buildTonfa() {
  const g = new THREE.Group();
  g.add(cyl(0.03, 0.03, 0.18, toon(G.dark), 0.04));
  const shaft = cyl(0.04, 0.04, 0.62, toon(G.dark), 0, 10); shaft.rotation.x = Math.PI / 2; shaft.position.set(0, 0.16, 0.12); g.add(shaft);
  g.add(box(0.09, 0.03, 0.62, toon(G.green), 0, 0.2, 0.12));
  return g;
}

function buildRayLaser() {
  // a hand-held ray emitter: grip, white body, glowing coils and a crystal focus
  const g = new THREE.Group();
  const glow = new THREE.MeshBasicMaterial({ color: '#C8FF9A', toneMapped: false });
  g.add(cyl(0.04, 0.045, 0.16, toon(G.dark), 0.0));
  g.add(cyl(0.075, 0.06, 0.42, toon(G.off), 0.27, 12));
  for (let i = 0; i < 3; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.016, 6, 16), glow); r.rotation.x = Math.PI / 2; r.position.y = 0.16 + i * 0.1; g.add(r); }
  g.add(box(0.03, 0.2, 0.09, toon(G.green), 0, 0.3, 0.07));
  const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), glow); tip.position.y = 0.52; tip.scale.y = 1.6; g.add(tip);
  return g;
}
function buildPlasma() {
  const g = new THREE.Group();
  g.add(cyl(0.035, 0.04, 0.26, toon(G.dark), 0.02, 10));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.014, 6, 16), toon(G.green, { emissive: G.green, ei: 1 })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.15; g.add(ring);
  const core = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.95, 4, 10), new THREE.MeshBasicMaterial({ color: '#F2FFE6', toneMapped: false }));
  core.position.y = 0.68; g.add(core);
  const aura = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.95, 4, 10), new THREE.MeshBasicMaterial({ color: G.green, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  aura.position.y = 0.68; g.add(aura);
  return g;
}
function buildRailLance() {
  const g = new THREE.Group();
  const glow = new THREE.MeshBasicMaterial({ color: '#E6FFD0', toneMapped: false });
  g.add(cyl(0.035, 0.035, 1.5, toon(G.dark), 0.35, 8));
  for (const s of [-1, 1]) g.add(box(0.025, 0.85, 0.05, toon(G.off), s * 0.055, 0.9, 0));
  for (let i = 0; i < 4; i++) { const c = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.014, 6, 14), glow); c.rotation.x = Math.PI / 2; c.position.y = 0.6 + i * 0.16; g.add(c); }
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.34, 8), toon(G.white)); tip.position.y = 1.5; g.add(tip);
  return g;
}

/** Rarity + mastery variant glow. Materials are cloned per weapon so glows never leak between fighters. */
export function applyWeaponLook(obj: THREE.Object3D, rarity: number, variant: number) {
  const glow = Math.max([0, 0.12, 0.3, 0.55][rarity] ?? 0, [0, 0.22, 0.42, 0.75][variant] ?? 0);
  const color = variant >= 2 || rarity >= 3 ? '#FFFFFF' : G.green;
  obj.traverse((x) => {
    const m = x as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    if (!glow) return;
    const mat = (m.material as THREE.MeshToonMaterial).clone();
    if (!mat.emissive || mat.emissiveIntensity < glow) { mat.emissive = new THREE.Color(color).lerp(new THREE.Color(G.green), 0.35); mat.emissiveIntensity = glow; }
    m.material = mat;
  });
}

/** Returns [mainHand, offHand|null] weapon objects for a fighter. */
export function createWeapon(w: WeaponId, rarity = 0, variant = 0): [THREE.Object3D | null, THREE.Object3D | null] {
  const L = loaded!;
  let out: [THREE.Object3D | null, THREE.Object3D | null] = [null, null];
  switch (w) {
    case 'katana': { const s = remapWeapon(L.weapons.get('sword_1handed')!, G.green, G.off); s.scale.set(0.85, 1.15, 0.85); out = [s, null]; break; }
    case 'odachi': { const s = remapWeapon(L.weapons.get('sword_1handed')!, G.off, G.white); s.scale.set(0.75, 1.75, 0.75); out = [s, null]; break; }
    case 'greatsword': out = [remapWeapon(L.weapons.get('sword_2handed')!, G.off, G.white), null]; break;
    case 'dual': out = [remapWeapon(L.weapons.get('dagger')!, G.green, G.white, G.green), remapWeapon(L.weapons.get('dagger')!, G.green, G.white, G.green)]; break;
    case 'staff': {
      const s = remapWeapon(L.weapons.get('staff')!, G.green, G.white);
      const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 2), toon(G.green, { emissive: G.green, ei: 1.2 })); orb.position.y = 1.32; s.add(orb);
      out = [s, null]; break;
    }
    case 'axe': out = [remapWeapon(L.weapons.get('axe_2handed')!, G.off, G.white), null]; break;
    case 'hammer': out = [buildHammer(), null]; break;
    case 'spear': out = [buildSpear(), null]; break;
    case 'scythe': out = [buildScythe(), null]; break;
    case 'gauntlets': out = [buildGauntlet(), buildGauntlet()]; break;
    case 'rapier': out = [buildRapier(), null]; break;
    case 'mace': out = [buildMace(), null]; break;
    case 'fans': out = [buildFan(), buildFan()]; break;
    case 'kusarigama': out = [buildSickle(), null]; break;
    case 'tonfa': out = [buildTonfa(), buildTonfa()]; break;
    case 'raylaser': out = [buildRayLaser(), null]; break;
    case 'plasma': out = [buildPlasma(), null]; break;
    case 'raillance': out = [buildRailLance(), null]; break;
    default: out = [null, null];
  }
  for (const o of out) if (o) applyWeaponLook(o, rarity, variant);
  return out;
}

/** Length from grip to the striking tip (for trails), measured from the model. */
const tipCache = new Map<WeaponId, number>();
export function weaponTip(w: WeaponId) {
  if (tipCache.has(w)) return tipCache.get(w)!;
  const [o] = createWeapon(w);
  const t = o ? Math.max(0.15, new THREE.Box3().setFromObject(o).max.y) : 0.15;
  tipCache.set(w, t);
  return t;
}

/** Static display version of a weapon (for floor pickups and the Armory). */
export function createPickup(w: WeaponId, rarity = 0) {
  const [a] = createWeapon(w, rarity, 0);
  return a;
}
