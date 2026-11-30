import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { EffectComposer, Bloom, SMAA, Vignette, HueSaturation, BrightnessContrast, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { MAPS } from '../../../shared/maps';
import { MODES, type ModeId, type WeaponId } from '../../../shared/constants';
import { latest, meta } from '../net';
import { updateView, view } from './interp';
import { cam, startInput, stopInput } from './input';
import { Character, NameTag } from './Character';
import { World } from './World';
import { Effects } from './Effects';
import { EnergyFx } from './Energy';
import { ContextGuard, ShaderWarmup } from './Warmup';
import { fxState } from './fxState';
import { Q, settings, type Quality } from './settings';
import { raycast } from '../../../server/physics';
import { hudBus } from '../ui/hudBus';
import { setListener } from './audio';
import { MotionFxEffect } from './motionFx';

function useQuality(): Quality {
  const [q, setQ] = useState(settings.get().quality);
  useEffect(() => settings.sub((s) => setQ(s.quality)), []);
  return q;
}

/** Third-person camera: damped follow, collision, FOV kicks, trauma shake, intro/victory/death presentation. */
function CameraRig({ mode, sun }: { mode: ModeId; sun: React.MutableRefObject<THREE.DirectionalLight | null> }) {
  const { camera, scene } = useThree();
  const map = MAPS[MODES[mode].map];
  const st = useRef({ look: new THREE.Vector3(0, 1.5, 0), pos: new THREE.Vector3(0, 12, 20), dist: 5.2, introT: 0, fov: 72, killer: '' as string, shakeT: 0 });
  useEffect(() => hudBus.on('elimBanner', (e: { victim: boolean; name: string }) => { if (e.victim) st.current.killer = [...view.values()].find((p) => p.st !== 'dead' && p.n === e.name)?.id ?? ''; }), []);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    updateView(dt);
    const s = st.current;
    const snap = latest();
    const me = view.get(meta.you);
    if (!me || !snap) return;
    const pcam = camera as THREE.PerspectiveCamera;
    const set = settings.get();

    // choose subject
    let subject = me;
    let mode2: 'play' | 'intro' | 'victory' | 'spectate' | 'demo' = 'play';
    const focus = fxState.focus && fxState.focus.until > performance.now() ? view.get(fxState.focus.id) : undefined;
    if (focus) { subject = focus; mode2 = 'demo'; }
    else if (snap.phase === 'countdown') mode2 = 'intro';
    else if (snap.phase === 'ended') { const w = [...view.values()].find((p) => p.st !== 'dead'); if (w) { subject = w; mode2 = 'victory'; } }
    else if (me.st === 'dead') {
      const k = s.killer ? view.get(s.killer) : undefined;
      subject = k && k.st !== 'dead' ? k : [...view.values()].filter((p) => p.st !== 'dead').sort((a, b) => b.k - a.k)[0] ?? me;
      mode2 = 'spectate';
    }

    const tx = subject.rx, ty = subject.ry, tz = subject.rz;
    let desired: THREE.Vector3;
    const look = new THREE.Vector3();
    const tgt = mode2 === 'demo' && fxState.focus?.target ? view.get(fxState.focus.target) : undefined;
    if (mode2 === 'demo' && tgt) {
      // demo: fixed broadside of the Master and his dummy, framed on the midpoint
      s.introT += dt;
      const mx = (tx + tgt.rx) / 2, mz = (tz + tgt.rz) / 2;
      const ax = tgt.rx - tx, az = tgt.rz - tz, al = Math.hypot(ax, az) || 1;
      let px = -az / al, pz = ax / al;
      if (pz < 0) { px = -px; pz = -pz; } // always shoot from the south side
      const d = 4.4 + Math.min(3.5, al * 0.4);
      const drift = Math.sin(s.introT * 0.4) * 0.6;
      desired = new THREE.Vector3(mx + px * d + (ax / al) * drift, Math.max(ty, tgt.ry) + 1.75, mz + pz * d + (az / al) * drift);
      look.set(mx, Math.max(ty, tgt.ry) + 0.85, mz);
    } else if (mode2 === 'intro' || mode2 === 'victory' || mode2 === 'demo') {
      s.introT += dt;
      // demo: side-on view of the Master and the dummy he is working on
      const ang = subject.ryaw + (mode2 === 'intro' ? -0.9 + s.introT * 0.22 : mode2 === 'demo' ? Math.PI / 2 + 0.35 + s.introT * 0.05 : s.introT * 0.35);
      const d = mode2 === 'intro' ? 3.6 + s.introT * 0.12 : mode2 === 'demo' ? 6.2 : 4.2;
      const dx = -Math.sin(ang), dz = -Math.cos(ang);
      const hit = raycast(map, tx, ty + 1.45, tz, dx, 0, dz, d + 0.3);
      const dd = hit !== null ? Math.max(1.4, hit - 0.35) : d;
      desired = new THREE.Vector3(tx + dx * dd, ty + 1.45, tz + dz * dd);
      look.set(tx, ty + 1.15, tz);
    } else {
      s.introT = 0;
      const pitch = cam.pitch, yaw = cam.yaw;
      const dist = mode2 === 'spectate' ? 7 : 5.2;
      const head = new THREE.Vector3(tx + Math.cos(yaw) * 0.55, ty + 1.65, tz - Math.sin(yaw) * 0.55);
      const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      // collision: pull the camera in front of walls/rocks
      const hit = raycast(map, head.x, head.y, head.z, dir.x, dir.y, dir.z, dist + 0.3);
      const want = hit !== null ? Math.max(1.2, hit - 0.35) : dist;
      s.dist += (want - s.dist) * Math.min(1, dt * (want < s.dist ? 25 : 4));
      desired = head.clone().addScaledVector(dir, s.dist);
      if (map.ground) desired.y = Math.max(desired.y, 0.4);
      look.set(head.x, head.y - 0.1, head.z);
    }
    // impact hold: when you land or take a hit the camera briefly holds, selling the hit-stop
    const held = (fxState.hitstop.get(meta.you) ?? 0) > performance.now();
    const k = (1 - Math.exp(-dt * (mode2 === 'play' ? 22 : mode2 === 'demo' ? 6 : 4))) * (held ? 0.15 : 1);
    s.pos.lerp(desired, k);
    s.look.lerp(look, 1 - Math.exp(-dt * (mode2 === 'play' ? 30 : 5)));
    camera.position.copy(s.pos);
    camera.lookAt(s.look);
    if (location.hash === '#overview') { camera.position.set(-125, 62, 118); camera.lookAt(5, 0, -10); const fg = scene.fog as THREE.Fog; fg.near = 300; fg.far = 900; }
    setListener(camera.position.x, camera.position.y, camera.position.z);

    // FOV: speed + kicks
    const speedy = me.st === 'dash' || me.an === 'blink' ? 9 : 0;
    fxState.fovKick = Math.max(0, fxState.fovKick - dt * 14);
    const targetFov = set.fov + speedy + fxState.fovKick + (mode2 === 'intro' ? -12 : 0);
    s.fov += (targetFov - s.fov) * Math.min(1, dt * 8);
    if (Math.abs(pcam.fov - s.fov) > 0.01) { pcam.fov = s.fov; pcam.updateProjectionMatrix(); }

    // controlled trauma shake
    fxState.trauma = Math.max(0, fxState.trauma - dt * 1.8);
    if (set.shake && fxState.trauma > 0) {
      s.shakeT += dt * 38;
      const a = fxState.trauma * fxState.trauma;
      camera.position.x += Math.sin(s.shakeT * 1.1) * a * 0.28;
      camera.position.y += Math.sin(s.shakeT * 1.7 + 1) * a * 0.22;
      camera.rotateZ(Math.sin(s.shakeT * 0.9 + 2) * a * 0.03);
    }

    // sun + shadow frustum follow the action
    if (sun.current) {
      sun.current.position.set(tx + 30, ty + 45, tz + 18);
      sun.current.target.position.set(tx, ty, tz);
      sun.current.target.updateMatrixWorld();
    }
  }, -2);
  return null;
}

function Players() {
  const [roster, setRoster] = useState<{ id: string; key: string; n: string; bot: boolean }[]>([]);
  useEffect(() => {
    const t = setInterval(() => {
      const s = latest();
      if (!s) return;
      const next = s.players.map((p) => ({ id: p.id, key: `${p.id}:${p.cos.character}:${p.cos.hair}:${p.cos.primary}:${p.cos.accent}`, n: p.n, bot: p.bot }));
      setRoster((r) => (r.length === next.length && r.every((x, i) => x.key === next[i].key) ? r : next));
    }, 150);
    return () => clearInterval(t);
  }, []);
  return (
    <>
      {roster.map((r) => <PlayerView key={r.key} id={r.id} name={r.n} bot={r.bot} />)}
    </>
  );
}

function PlayerView({ id, name, bot }: { id: string; name: string; bot: boolean }) {
  const key = (x?: { w: string; r: number; mv: number }) => (x ? `${x.w}|${x.r ?? 0}|${x.mv ?? 0}` : 'fists|0|0');
  const [wk, setWk] = useState(() => key(latest()?.players.find((x) => x.id === id)));
  useEffect(() => {
    const t = setInterval(() => { const k = key(latest()?.players.find((x) => x.id === id)); if (k !== wk) setWk(k); }, 120);
    return () => clearInterval(t);
  }, [id, wk]);
  const [weapon, rs, ms] = wk.split('|') as [WeaponId, string, string];
  const p = latest()?.players.find((x) => x.id === id);
  const get = useMemo(() => () => view.get(id), [id]);
  if (!p) return null;
  return (
    <>
      <Character cos={p.cos} weapon={weapon} rarity={Number(rs)} variant={Number(ms)} get={get} isYou={id === meta.you} showTag />
      {id !== meta.you && <NameTag name={name} bot={bot} role={p.ro} get={get} ally={p.tm === undefined ? undefined : p.tm === latest()?.players.find((x) => x.id === meta.you)?.tm} />}
    </>
  );
}

function Post({ quality }: { quality: Quality }) {
  const f = Q(quality);
  const { camera } = useThree();
  const hs = useRef<{ saturation: number } | null>(null);
  const mfx = useMemo(() => new MotionFxEffect(camera), [camera]);
  useEffect(() => () => { try { (mfx as { dispose?: () => void }).dispose?.(); } catch { /* composer already released it */ } }, [mfx]);
  const ms = useRef({ speed: 0, impact: 0, lastKick: 0, subj: new THREE.Vector3(), v: new THREE.Vector3() });
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const me = view.get(meta.you);
    const target = me?.st === 'dead' && latest()?.phase === 'live' ? -0.55 : 0;
    if (hs.current) hs.current.saturation += (target - hs.current.saturation) * Math.min(1, dt * 3);

    // motion FX drive: speed from your own velocity, impact from camera FOV kicks
    const s = ms.current, d = mfx.drive, on = settings.get().motionBlur;
    d.blur = on;
    let want = 0;
    if (me && on && me.st !== 'dead') {
      const sp = Math.hypot(me.vx ?? 0, me.vz ?? 0, (me.vy ?? 0) * 0.5);
      const burst = me.st === 'dash' || me.an === 'rush' || me.an === 'blink';
      want = Math.min(1, Math.max(0, (sp - 11) / 9)) * (burst ? 1 : 0.65);
    }
    s.speed += (want - s.speed) * Math.min(1, dt * (want > s.speed ? 16 : 5));
    if (fxState.fovKick > s.lastKick + 0.5) s.impact = Math.max(s.impact, Math.min(1, fxState.fovKick / 7));
    s.lastKick = fxState.fovKick;
    s.impact = Math.max(0, s.impact - dt * 3.2);
    d.speed = s.speed;
    d.lines = Math.min(1, Math.max(0, (s.speed - 0.3) / 0.45));
    d.impact = on ? s.impact : 0;
    const following = me && me.st !== 'dead' && !(fxState.focus && fxState.focus.until > performance.now());
    if (me && following) {
      s.subj.set(me.rx, me.ry + 1.1, me.rz); d.subject = s.subj;
      s.v.copy(s.subj).project(camera); d.cx = s.v.x * 0.5 + 0.5; d.cy = s.v.y * 0.5 + 0.5;
    } else { d.subject = null; d.cx = 0.5; d.cy = 0.5; }
  });
  if (!f.post) return null;
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <primitive object={mfx} dispose={null} />
      <Bloom luminanceThreshold={0.82} luminanceSmoothing={0.2} intensity={0.55} mipmapBlur />
      <HueSaturation ref={hs as never} saturation={0} />
      <BrightnessContrast brightness={0.0} contrast={0.08} />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      <Vignette offset={0.32} darkness={0.38} />
      <SMAA />
    </EffectComposer>
  );
}

/** If the browser refuses to give the game a new GPU context, say so instead of leaving a blank screen. */
class GpuBoundary extends Component<{ children: ReactNode }, { dead: boolean }> {
  state = { dead: false };
  static getDerivedStateFromError() { return { dead: true }; }
  componentDidCatch(e: unknown) { console.warn('graphics stopped', e); }
  render() {
    if (!this.state.dead) return this.props.children;
    return (
      <div className="gpu-dead">
        <b>Graphics stopped</b>
        <span>Your browser reset its graphics. Reloading usually fixes it.</span>
        <button className="btn" onClick={() => location.reload()}>Reload</button>
      </div>
    );
  }
}

export function Game({ mode }: { mode: ModeId }) {
  const map = MAPS[MODES[mode].map];
  const quality = useQuality();
  const f = Q(quality);
  const sun = useRef<THREE.DirectionalLight | null>(null);
  const [life, setLife] = useState(0);
  const rebuild = useCallback(() => setLife((n) => n + 1), []);
  useEffect(() => {
    startInput();
    cam.yaw = 0; cam.pitch = 0.28;
    const once = setInterval(() => {
      const me = latest()?.players.find((p) => p.id === meta.you);
      if (me) { cam.yaw = Math.atan2(me.x, me.z); clearInterval(once); }
    }, 50);
    return () => { stopInput(); clearInterval(once); };
  }, []);

  const fog = map.ground ? '#E9F3E6' : '#EAF5EE';
  return (
    <GpuBoundary key={life}>
    <Canvas
      key={`${quality}-${life}`}
      shadows={f.shadows}
      dpr={f.dpr}
      camera={{ fov: 72, near: 0.1, far: 700, position: [0, 10, 10] }}
      gl={{ antialias: !f.post, powerPreference: 'high-performance', toneMapping: f.post ? THREE.NoToneMapping : THREE.NeutralToneMapping, toneMappingExposure: 1.0 }}
      onCreated={({ gl }) => { gl.debug.checkShaderErrors = !!import.meta.env.DEV; }}
      onPointerDown={(e) => { try { (e.target as HTMLCanvasElement).requestPointerLock?.()?.catch?.(() => {}); } catch { /* sandboxed */ } }}
    >
      <fog attach="fog" args={[fog, map.ground ? 70 : 60, map.ground ? 300 : 220]} />
      <hemisphereLight args={['#FFFFFF', map.ground ? '#86B56A' : '#B9D9C2', 0.75]} />
      <ambientLight intensity={0.18} />
      <directionalLight
        ref={sun} intensity={2.6} color="#FFFDF4" castShadow={f.shadows}
        shadow-mapSize={[f.shadowRes, f.shadowRes]} shadow-camera-left={-34} shadow-camera-right={34} shadow-camera-top={34} shadow-camera-bottom={-34}
        shadow-camera-near={10} shadow-camera-far={100} shadow-bias={-0.0004} shadow-normalBias={0.09} shadow-radius={3}
      />
      <directionalLight position={[-30, 20, -25]} intensity={0.45} color="#E6F6DA" />
      <CameraRig mode={mode} sun={sun} />
      <World map={map} />
      <Players />
      <Effects />
      <EnergyFx map={map} />
      <ShaderWarmup />
      <ContextGuard onDead={rebuild} />
      <Post quality={quality} />
    </Canvas>
    </GpuBoundary>
  );
}
