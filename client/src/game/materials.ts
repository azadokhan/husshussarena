// Shared rendering helpers: toon ramp, palette remapping, rim light, outlines and wind animation.
import * as THREE from 'three';

export const PALETTE = { green: '#A8E66A', white: '#FFFFFF', dark: '#202720', off: '#F3F6F2' };

/** 4-step soft toon ramp shared by every toon material. */
export const toonRamp = (() => {
  const data = new Uint8Array([90, 160, 225, 255]);
  const t = new THREE.DataTexture(data, 4, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();

/** Global uniforms animated once per frame (wind, time). */
export const globalUniforms = { uTime: { value: 0 }, uWind: { value: 1 } };

const toonCache = new Map<string, THREE.MeshToonMaterial>();
export function toon(color: string, opts: { emissive?: string; ei?: number; wind?: number; vcol?: boolean; transparent?: boolean; opacity?: number; side?: THREE.Side } = {}) {
  const key = JSON.stringify([color, opts]);
  let m = toonCache.get(key);
  if (m) return m;
  m = new THREE.MeshToonMaterial({ color, gradientMap: toonRamp, vertexColors: !!opts.vcol, transparent: !!opts.transparent, opacity: opts.opacity ?? 1, side: opts.side ?? THREE.FrontSide });
  if (opts.emissive) { m.emissive = new THREE.Color(opts.emissive); m.emissiveIntensity = opts.ei ?? 0.6; }
  if (opts.wind) addWind(m, opts.wind);
  toonCache.set(key, m);
  return m;
}

/** Vertex wind sway (strength scales with local height). Works with instancing. */
export function addWind(m: THREE.Material, strength: number) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = globalUniforms.uTime;
    sh.uniforms.uWind = globalUniforms.uWind;
    sh.vertexShader = 'uniform float uTime; uniform float uWind;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vec4 wp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
      #endif
      wp = modelMatrix * wp;
      float h = max(position.y, 0.0);
      float sway = sin(uTime * 1.7 + wp.x * 0.35 + wp.z * 0.25) + 0.5 * sin(uTime * 3.1 + wp.x * 0.9);
      transformed.x += sway * ${strength.toFixed(3)} * h * uWind;
      transformed.z += cos(uTime * 1.3 + wp.z * 0.4) * ${(strength * 0.6).toFixed(3)} * h * uWind;`,
    );
  };
  m.customProgramCacheKey = () => `wind${strength}`;
}

/** Fresnel rim light + hit flash, for characters so they read clearly against the scene. */
export function addRim(m: THREE.MeshToonMaterial, rimColor = '#FFFFFF', strength = 0.55) {
  const flash = { value: 0 };
  m.userData.flash = flash;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRimColor = { value: new THREE.Color(rimColor) };
    sh.uniforms.uRim = { value: strength };
    sh.uniforms.uFlash = flash;
    sh.fragmentShader = 'uniform vec3 uRimColor; uniform float uRim; uniform float uFlash;\n' + sh.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float fres = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0);
      outgoingLight += uRimColor * fres * uRim;
      outgoingLight = mix(outgoingLight, vec3(1.0), uFlash);
      #include <opaque_fragment>`,
    );
  };
  m.customProgramCacheKey = () => 'rim';
  return m;
}

/** Inverted-hull outline material; works on skinned meshes. */
const outlineCache = new Map<number, THREE.MeshBasicMaterial>();
export function outlineMaterial(thickness = 0.022) {
  let m = outlineCache.get(thickness);
  if (m) return m;
  m = new THREE.MeshBasicMaterial({ color: PALETTE.dark, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    // push along the bind-pose normal before skinning, so the hull follows the animation
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n transformed += normalize(normal) * ${thickness.toFixed(4)};`);
  };
  m.customProgramCacheKey = () => `outline${thickness}`;
  outlineCache.set(thickness, m);
  return m;
}

// ---- Palette remap: maps any texture onto a dark → primary → accent → white luminance ramp ----
const remapCache = new Map<string, THREE.Texture>();
function hexRgb(h: string) { const c = new THREE.Color(h); return [c.r * 255, c.g * 255, c.b * 255]; }
export function remapTexture(src: THREE.Texture, primary: string, accent: string): THREE.Texture {
  const img = src.image as HTMLImageElement | ImageBitmap | undefined;
  if (!img) return src;
  const key = `${src.uuid}|${primary}|${accent}`;
  const hit = remapCache.get(key);
  if (hit) return hit;
  const w = img.width, h = img.height;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d')!;
  ctx.drawImage(img as CanvasImageSource, 0, 0);
  const d = ctx.getImageData(0, 0, w, h);
  const D = hexRgb(PALETTE.dark), Pm = hexRgb(primary), Ac = hexRgb(accent), W = hexRgb(PALETTE.white), O = hexRgb(PALETTE.off);
  const ramp = (L: number, a: number[], b: number[], c: number[]) => {
    const out = [0, 0, 0];
    if (L < 0.5) { const t = L / 0.5; for (let k = 0; k < 3; k++) out[k] = a[k] + (b[k] - a[k]) * t; }
    else { const t = (L - 0.5) / 0.5; for (let k = 0; k < 3; k++) out[k] = b[k] + (c[k] - b[k]) * t; }
    return out;
  };
  for (let i = 0; i < d.data.length; i += 4) {
    const r = d.data[i] / 255, g = d.data[i + 1] / 255, b = d.data[i + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx > 0 ? (mx - mn) / mx : 0;
    const L = 0.3 * r + 0.59 * g + 0.11 * b;
    let out: number[];
    if (r > g && g >= b && sat > 0.12 && sat < 0.5 && L > 0.62) {
      // skin: keep natural, nudged toward the off-white
      out = [d.data[i] * 0.8 + O[0] * 0.2, d.data[i + 1] * 0.8 + O[1] * 0.2, d.data[i + 2] * 0.8 + O[2] * 0.2];
    } else if (L < 0.16) {
      out = D; // outlines, eyes, deep shadows
    } else if (sat > 0.2) {
      // cloth / hair / colour accents -> primary family, keeping value contrast
      const Lc = Math.min(1, Math.max(0, (L - 0.12) * 1.5));
      out = ramp(Lc, D, Pm, Ac);
    } else {
      // greys / metals / whites -> neutral off-white family with dark green shadows
      const Lc = Math.min(1, Math.max(0, (L - 0.1) * 1.3));
      out = ramp(Lc, D, O, W);
    }
    d.data[i] = out[0]; d.data[i + 1] = out[1]; d.data[i + 2] = out[2];
  }
  ctx.putImageData(d, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = src.flipY;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  remapCache.set(key, tex);
  return tex;
}

// ---- Procedural canvas textures for effects ----
function canvasTex(size: number, draw: (c: CanvasRenderingContext2D, s: number) => void) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  draw(cv.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export const fxTextures = {
  glow: canvasTex(128, (c, s) => { const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,.6)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, s, s); }),
  star: canvasTex(128, (c, s) => {
    c.translate(s / 2, s / 2); c.fillStyle = '#fff';
    for (let i = 0; i < 8; i++) { c.rotate(Math.PI / 4); c.beginPath(); c.moveTo(0, -s * (i % 2 ? 0.3 : 0.48)); c.lineTo(s * 0.05, 0); c.lineTo(-s * 0.05, 0); c.fill(); }
    c.beginPath(); c.arc(0, 0, s * 0.1, 0, Math.PI * 2); c.fill();
  }),
  slash: canvasTex(256, (c, s) => {
    c.translate(s / 2, s / 2);
    const g = c.createLinearGradient(-s / 2, 0, s / 2, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.beginPath(); c.ellipse(0, s * 0.08, s * 0.48, s * 0.2, 0, Math.PI, 0); c.ellipse(0, s * 0.02, s * 0.44, s * 0.1, 0, 0, Math.PI, true); c.fill();
  }),
  ring: canvasTex(256, (c, s) => {
    const g = c.createRadialGradient(s / 2, s / 2, s * 0.32, s / 2, s / 2, s / 2); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.7, 'rgba(255,255,255,1)'); g.addColorStop(0.85, 'rgba(255,255,255,.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, s, s);
  }),
  hex: canvasTex(128, (c, s) => {
    c.translate(s / 2, s / 2); c.strokeStyle = '#fff'; c.lineWidth = s * 0.06; c.beginPath();
    for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI * 2; c.lineTo(Math.cos(a) * s * 0.42, Math.sin(a) * s * 0.42); }
    c.stroke(); c.globalAlpha = 0.25; c.fillStyle = '#fff'; c.fill();
  }),
};
