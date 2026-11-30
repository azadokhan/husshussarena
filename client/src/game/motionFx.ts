// Motion FX post effect: camera motion blur (depth reprojection), radial speed blur + speed lines,
// and an impact "punch" (zoom blur + chromatic split). One convolution pass, runs before bloom/tonemapping.
import * as THREE from 'three';
import { Effect, EffectAttribute } from 'postprocessing';

const frag = /* glsl */ `
uniform mat4 uInvViewProj;
uniform mat4 uPrevViewProj;
uniform float uScale;   // shutter / frame time (0 = camera blur off this frame)
uniform float uSpeed;   // 0..1 radial speed blur
uniform float uLines;   // 0..1 speed lines
uniform float uImpact;  // 0..1 zoom punch + chromatic split
uniform vec2 uCenter;   // player on screen (uv)
uniform float uClock;

float h1(float n) { return fract(sin(n) * 43758.5453); }

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  // camera motion: where was this pixel last frame?
  vec2 vel = vec2(0.0);
  if (uScale > 0.0) {
    vec4 ndc = vec4(uv * 2.0 - 1.0, min(depth, 0.9999) * 2.0 - 1.0, 1.0);
    vec4 wp = uInvViewProj * ndc; wp /= wp.w;
    vec4 pp = uPrevViewProj * wp;
    vec2 puv = (pp.xy / pp.w) * 0.5 + 0.5;
    vel = (uv - puv) * uScale;
    float l = length(vel);
    if (l > 0.05) vel *= 0.05 / l;
  }

  // radial (speed + impact), masked so the fighter in the middle stays readable
  vec2 dir = uv - uCenter;
  float r = length(vec2(dir.x * aspect, dir.y));
  float mask = smoothstep(0.14, 0.62, r);
  vec2 total = vel + dir * mask * (uSpeed * 0.055 + uImpact * 0.06);
  float ca = (uImpact * 0.007 + uSpeed * 0.0018) * mask;
  vec2 cdir = (dir / max(r, 1e-4)) * ca;

  vec3 col;
  float px = length(total * resolution);
  if (px < 0.8 && ca < 0.0004) {
    col = inputColor.rgb;
  } else {
    float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 10; i++) {
      float t = (float(i) + jit) / 10.0 - 0.5;
      vec2 p = uv - total * t;
      acc.r += texture2D(inputBuffer, p + cdir).r;
      acc.g += texture2D(inputBuffer, p).g;
      acc.b += texture2D(inputBuffer, p - cdir).b;
    }
    col = acc / 10.0;
  }

  // anime speed lines toward the edges
  if (uLines > 0.01) {
    float ang = atan(dir.y, dir.x * aspect) / 6.2831853 + 0.5;
    float k = ang * 90.0;
    float slice = floor(k);
    float seed = h1(slice * 1.73 + floor(uClock * 16.0) * 9.17);
    float w = fract(k);
    float thin = smoothstep(0.0, 0.18, w) * smoothstep(0.42, 0.22, w);
    float reach = mix(0.36, 0.62, h1(slice + 3.1));
    float line = step(0.7, seed) * thin * smoothstep(reach, reach + 0.25, r);
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 lc = lum > 0.55 ? vec3(0.016, 0.02, 0.016) : vec3(0.9, 0.93, 0.88);
    col = mix(col, lc, line * uLines * 0.38);
  }
  outputColor = vec4(col, inputColor.a);
}
`;

export interface MotionDrive { speed: number; lines: number; impact: number; cx: number; cy: number; subject: THREE.Vector3 | null; blur: boolean }

export class MotionFxEffect extends Effect {
  drive: MotionDrive = { speed: 0, lines: 0, impact: 0, cx: 0.5, cy: 0.5, subject: null, blur: true };
  private cam: THREE.Camera;
  private vp = new THREE.Matrix4();
  private prevWorld = new THREE.Matrix4();
  private prevProj = new THREE.Matrix4();
  private prevSubj = new THREE.Vector3();
  private hasPrev = false;
  private hasSubj = false;
  private tmp = new THREE.Matrix4();
  private f0 = new THREE.Vector3();
  private f1 = new THREE.Vector3();
  private clock = 0;

  constructor(camera: THREE.Camera) {
    super('MotionFx', frag, {
      attributes: EffectAttribute.CONVOLUTION | EffectAttribute.DEPTH,
      uniforms: new Map<string, THREE.Uniform>([
        ['uInvViewProj', new THREE.Uniform(new THREE.Matrix4())],
        ['uPrevViewProj', new THREE.Uniform(new THREE.Matrix4())],
        ['uScale', new THREE.Uniform(0)],
        ['uSpeed', new THREE.Uniform(0)],
        ['uLines', new THREE.Uniform(0)],
        ['uImpact', new THREE.Uniform(0)],
        ['uCenter', new THREE.Uniform(new THREE.Vector2(0.5, 0.5))],
        ['uClock', new THREE.Uniform(0)],
      ]),
    });
    this.cam = camera;
  }

  update(_r: THREE.WebGLRenderer, _i: THREE.WebGLRenderTarget, dt = 1 / 60) {
    const u = this.uniforms;
    const cam = this.cam;
    const d = this.drive;
    cam.updateMatrixWorld();
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    (u.get('uInvViewProj')!.value as THREE.Matrix4).copy(this.vp).invert();

    let scale = 0;
    if (this.hasPrev && d.blur) {
      // previous camera, shifted by how far the followed fighter moved: the player stays crisp,
      // turning / orbiting / FOV kicks smear the world.
      this.tmp.copy(this.prevWorld);
      if (d.subject && this.hasSubj) {
        const e = this.tmp.elements;
        e[12] += d.subject.x - this.prevSubj.x; e[13] += d.subject.y - this.prevSubj.y; e[14] += d.subject.z - this.prevSubj.z;
      }
      const moved = Math.hypot(this.tmp.elements[12] - cam.matrixWorld.elements[12], this.tmp.elements[13] - cam.matrixWorld.elements[13], this.tmp.elements[14] - cam.matrixWorld.elements[14]);
      this.f0.set(0, 0, -1).transformDirection(this.prevWorld);
      this.f1.set(0, 0, -1).transformDirection(cam.matrixWorld);
      const turned = this.f0.angleTo(this.f1);
      // a real camera cut (respawn, demo cam, teleport) is instant: judge by rate, not per-frame size
      const fdt = Math.max(dt, 1 / 240);
      if (dt < 0.1 && moved < 9 && moved / fdt < 70 && turned < 1.3 && turned / fdt < 22) {
        this.tmp.invert();
        (u.get('uPrevViewProj')!.value as THREE.Matrix4).multiplyMatrices(this.prevProj, this.tmp);
        scale = 0.9 * (1 / 60) / Math.max(dt, 1 / 240);
      }
    }
    u.get('uScale')!.value = scale;
    u.get('uSpeed')!.value = d.speed;
    u.get('uLines')!.value = d.lines;
    u.get('uImpact')!.value = d.impact;
    (u.get('uCenter')!.value as THREE.Vector2).set(d.cx, d.cy);
    this.clock += dt;
    u.get('uClock')!.value = this.clock;

    this.prevWorld.copy(cam.matrixWorld);
    this.prevProj.copy(cam.projectionMatrix);
    this.hasPrev = true;
    if (d.subject) { this.prevSubj.copy(d.subject); this.hasSubj = true; } else this.hasSubj = false;
  }
}
