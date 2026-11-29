// Skin finishes: shader effects injected into a fighter's toon materials, plus per-skin aura particles
// and the Founder (creator) regalia. All cosmetic.
import * as THREE from 'three';
import type { SkinId } from '../../../shared/cosmetics';
import type { CharacterInstance } from './assets';
import type { ParticleKind } from './fxState';

export const skinTime = { value: 0 };

const COMMON = /* glsl */ `
uniform float uSkinT;
varying vec3 vSkinL;
varying vec3 vSkinW;
float sk_h(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float sk_n(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(sk_h(i), sk_h(i + vec3(1, 0, 0)), f.x), mix(sk_h(i + vec3(0, 1, 0)), sk_h(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(sk_h(i + vec3(0, 0, 1)), sk_h(i + vec3(1, 0, 1)), f.x), mix(sk_h(i + vec3(0, 1, 1)), sk_h(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float sk_fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * sk_n(p); p *= 2.03; a *= 0.5; } return s; }
`;

// each snippet rewrites outgoingLight (linear, pre-tonemap). skS = lighting factor, skF = fresnel, t = time,
// P = bind-pose position (stable on the body), Wp = world position.
const BODY: Record<Exclude<SkinId, 'none'>, string> = {
  marble: `
    float v = sk_fbm(P * 2.2);
    float vein = 1.0 - smoothstep(0.0, 0.07, abs(sin((P.x * 1.3 + P.y * 2.1 + P.z + v * 3.2) * 4.0)));
    vec3 base = mix(vec3(0.94, 0.95, 0.92), vec3(0.76, 0.78, 0.75), v);
    outgoingLight = base * (0.32 + 0.78 * skS) * (1.0 - vein * 0.8) + vec3(0.9) * skF * 0.3;`,
  neon: `
    vec3 g = vec3(0.66, 0.9, 0.42);
    float bands = smoothstep(0.0, 0.05, abs(fract(P.y * 2.4 - t * 0.7) - 0.5) - 0.44);
    vec3 q = P * 7.0; vec3 gq = abs(fract(q) - 0.5);
    float circuit = step(0.46, max(gq.x, gq.z)) * step(0.55, sk_n(floor(q) * 0.7));
    float pulse = 0.6 + 0.4 * sin(t * 3.0 + P.y * 4.0);
    outgoingLight = vec3(0.025, 0.03, 0.025) * (0.4 + skS) + g * (circuit * 1.7 * pulse + bands * 2.6) + g * pow(skF, 1.5) * 2.0;`,
  frost: `
    float c = sk_n(P * 5.0); float facet = floor(c * 5.0) / 5.0;
    vec3 base = mix(vec3(0.70, 0.87, 0.93), vec3(0.96, 0.99, 1.0), facet);
    float spark = step(0.982, sk_h(floor(Wp * 20.0) + floor(t * 5.0)));
    outgoingLight = base * (0.42 + 0.72 * skS) + vec3(0.8, 1.0, 1.0) * skF * 0.9 + vec3(2.6) * spark;`,
  toxic: `
    float n = sk_fbm(P * 3.0 + vec3(0.0, -t * 0.55, t * 0.2));
    float blob = smoothstep(0.56, 0.62, n);
    vec3 goo = mix(vec3(0.2, 0.46, 0.07), vec3(0.55, 0.9, 0.2), n);
    outgoingLight = goo * (0.4 + 0.8 * skS) + vec3(0.8, 1.0, 0.35) * blob * 1.5 + vec3(0.7, 1.0, 0.3) * skF * 0.9;`,
  holo: `
    float scan = 0.55 + 0.45 * step(0.5, fract(Wp.y * 24.0 - t * 2.5));
    float glitch = step(0.92, sk_h(vec3(floor(t * 10.0), floor(Wp.y * 6.0), 1.0)));
    vec3 hc = mix(vec3(0.5, 0.95, 0.72), vec3(0.95, 1.0, 0.97), skF);
    outgoingLight = hc * (0.55 + skF * 1.5) * scan * (1.0 + glitch * 1.4);
    diffuseColor.a = clamp(0.38 + skF * 0.7, 0.0, 1.0) * (0.72 + 0.28 * scan);`,
  void: `
    vec2 sp = gl_FragCoord.xy;
    vec3 cell = vec3(floor(sp / 2.5), 3.0);
    float star = step(0.993, sk_h(cell));
    float tw = 0.5 + 0.5 * sin(t * 4.0 + sk_h(cell + 7.0) * 40.0);
    float neb = sk_fbm(vec3(sp * 0.006, t * 0.05));
    vec3 space = vec3(0.004, 0.006, 0.008) + vec3(0.05, 0.13, 0.04) * smoothstep(0.45, 0.8, neb);
    outgoingLight = space + vec3(1.8) * star * tw + vec3(0.66, 0.9, 0.42) * pow(skF, 1.4) * 2.4;`,
  prism: `
    float hh = skF * 1.6 + dot(normalize(normal), vec3(0.4, 0.7, 0.2)) * 0.8 + t * 0.15 + P.y * 0.3;
    vec3 rb = 0.5 + 0.5 * cos(6.28318 * (hh + vec3(0.0, 0.33, 0.67)));
    outgoingLight = mix(vec3(0.92), rb, 0.72) * (0.42 + 0.78 * skS) + rb * skF * 1.4;`,
  creator: `
    float fl = sk_fbm(P * 2.5 + vec3(0.0, t * 0.35, 0.0));
    float vein = 1.0 - smoothstep(0.0, 0.085, abs(fl - 0.5));
    vec3 pearl = vec3(0.96, 0.95, 0.91);
    vec3 gold = vec3(1.0, 0.78, 0.32);
    float spark = step(0.988, sk_h(floor(P * 30.0) + floor(t * 4.0)));
    outgoingLight = mix(pearl * (0.42 + 0.72 * skS), gold * (0.6 + 0.6 * skS), vein * 0.85) + gold * vein * 0.9 + vec3(0.66, 0.9, 0.42) * pow(skF, 2.0) * 1.7 + gold * spark * 3.2;`,
};

/** Apply a skin finish to a freshly built character instance. */
export function applySkin(inst: CharacterInstance, skin: SkinId) {
  if (skin === 'none' || !(skin in BODY)) return;
  const body = BODY[skin as Exclude<SkinId, 'none'>];
  for (const m of inst.materials) {
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      prev.call(m, sh, r); // rim + hit flash
      sh.uniforms.uSkinT = skinTime;
      if (sh.uniforms.uRim) sh.uniforms.uRim.value = skin === 'marble' || skin === 'frost' ? 0.15 : 0;
      sh.vertexShader = 'varying vec3 vSkinL;\nvarying vec3 vSkinW;\n' + sh.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vSkinL = position;')
        .replace('#include <project_vertex>', 'vSkinW = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#include <project_vertex>');
      sh.fragmentShader = COMMON + sh.fragmentShader.replace(
        'float fres = pow(',
        `{ vec3 P = vSkinL; vec3 Wp = vSkinW; float t = uSkinT;
          const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
          float skS = clamp(dot(outgoingLight, LW) / max(dot(diffuseColor.rgb, LW), 0.04), 0.0, 1.6);
          float skF = pow(1.0 - clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0), 2.5);
          ${body}
        }
        float fres = pow(`,
      );
    };
    m.customProgramCacheKey = () => `rim_skin_${skin}`;
    if (skin === 'holo') { m.transparent = true; m.depthWrite = true; }
    m.needsUpdate = true;
  }
  if (skin === 'holo') for (const o of inst.outlines) o.visible = false;
}

/** Ambient particles per skin: [kind, colours, rate per second idle, rate moving, speed, size]. */
export const SKIN_AURA: Partial<Record<SkinId, { kind: ParticleKind; colors: string[]; idle: number; moving: number; speed: number; size: number; feet?: boolean }>> = {
  marble: { kind: 'dust', colors: ['#F3F6F2'], idle: 0, moving: 7, speed: 0.8, size: 0.7, feet: true },
  neon: { kind: 'spark', colors: ['#A8E66A', '#D8FFB0'], idle: 4, moving: 16, speed: 2.5, size: 0.8 },
  frost: { kind: 'energy', colors: ['#FFFFFF', '#DFF6FF'], idle: 6, moving: 12, speed: 0.6, size: 0.55 },
  toxic: { kind: 'spark', colors: ['#7BC23A', '#A8E66A'], idle: 5, moving: 9, speed: 0.6, size: 1.0 },
  holo: { kind: 'energy', colors: ['#C9FFE6', '#FFFFFF'], idle: 5, moving: 10, speed: 0.8, size: 0.5 },
  void: { kind: 'energy', colors: ['#202720', '#202720', '#A8E66A'], idle: 8, moving: 14, speed: 0.7, size: 0.8 },
  prism: { kind: 'energy', colors: ['#FF8FA3', '#FFD36E', '#9BF0A0', '#8FD3FF', '#C59BEB'], idle: 7, moving: 14, speed: 1, size: 0.6 },
  creator: { kind: 'energy', colors: ['#FFD36E', '#FFFFFF', '#A8E66A'], idle: 10, moving: 18, speed: 0.9, size: 0.7 },
};

/** Founder regalia: a floating crown and a ring of orbiting runes. */
export function buildRegalia() {
  const g = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: '#FFD36E', emissive: '#FFB83A', emissiveIntensity: 1.6, metalness: 0.6, roughness: 0.3 });
  const pearl = new THREE.MeshStandardMaterial({ color: '#FFFFFF', emissive: '#E9FFD9', emissiveIntensity: 1.2 });
  const crown = new THREE.Group();
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.035, 8, 32), gold);
  band.rotation.x = Math.PI / 2;
  crown.add(band);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.2, 6), gold);
    spike.position.set(Math.cos(a) * 0.26, 0.1, Math.sin(a) * 0.26);
    crown.add(spike);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.03), pearl);
    gem.position.set(Math.cos(a) * 0.26, 0.22, Math.sin(a) * 0.26);
    crown.add(gem);
  }
  crown.position.y = 2.2;
  crown.name = 'crown';
  g.add(crown);
  const runes = new THREE.Group();
  runes.name = 'runes';
  const runeMat = new THREE.MeshBasicMaterial({ color: '#C8FF9A', toneMapped: false });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const r = new THREE.Mesh(new THREE.TetrahedronGeometry(0.07), i % 2 ? runeMat : gold);
    r.position.set(Math.cos(a) * 0.8, 0, Math.sin(a) * 0.8);
    runes.add(r);
  }
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.008, 4, 64), new THREE.MeshBasicMaterial({ color: '#FFE3A0', transparent: true, opacity: 0.55, toneMapped: false }));
  halo.rotation.x = Math.PI / 2;
  runes.add(halo);
  runes.position.y = 1.0;
  g.add(runes);
  return g;
}
export function animateRegalia(g: THREE.Object3D, t: number) {
  const crown = g.getObjectByName('crown'), runes = g.getObjectByName('runes');
  if (crown) { crown.position.y = 2.2 + Math.sin(t * 2) * 0.05; crown.rotation.y = t * 0.6; }
  if (runes) { runes.rotation.y = -t * 1.4; runes.position.y = 1.0 + Math.sin(t * 1.3) * 0.12; runes.children.forEach((c, i) => { c.rotation.x = t * 3 + i; c.rotation.y = t * 2; }); }
}

// ---------- emote speech bubbles ----------
const bubbleCache = new Map<string, THREE.CanvasTexture>();
export function bubbleTexture(text: string) {
  let tex = bubbleCache.get(text);
  if (tex) return tex;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 112;
  const x = c.getContext('2d')!;
  x.fillStyle = '#FFFFFF';
  x.strokeStyle = '#202720';
  x.lineWidth = 6;
  const r = 34;
  x.beginPath();
  x.moveTo(r + 4, 4); x.lineTo(252 - r, 4); x.quadraticCurveTo(252, 4, 252, 4 + r); x.lineTo(252, 84 - r); x.quadraticCurveTo(252, 84, 252 - r, 84);
  x.lineTo(150, 84); x.lineTo(128, 108); x.lineTo(112, 84);
  x.lineTo(4 + r, 84); x.quadraticCurveTo(4, 84, 4, 84 - r); x.lineTo(4, 4 + r); x.quadraticCurveTo(4, 4, 4 + r, 4); x.closePath();
  x.fill(); x.stroke();
  x.fillStyle = '#202720';
  x.font = `800 ${text.length > 7 ? 34 : 44}px Inter, system-ui, sans-serif`;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 128, 46);
  tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  bubbleCache.set(text, tex);
  return tex;
}
