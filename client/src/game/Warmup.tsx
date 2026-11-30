// Shader warm-up. WebGL builds a shader program the first time each kind of material is drawn, and on many
// machines (Macs especially) that blocks for a noticeable moment. Skins, weapons, shadows and effects first appear
// during a match, so those builds used to land mid-fight as multi-second freezes. Here we build them all up front,
// in the background where the browser supports it, while the match is still counting down.
import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { WEAPON_LIST } from '../../../shared/constants';
import { SKIN_LIST, type SkinId } from '../../../shared/cosmetics';
import { createCharacter, createWeapon } from './assets';
import { applySkin, buildRegalia } from './skins';
import { PALETTE } from './materials';
import { Q, settings } from './settings';

// warm materials stay alive as long as their renderer: disposing them would release the shared programs
const kept = new WeakMap<THREE.WebGLRenderer, THREE.Object3D>();
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

function buildWarmSet() {
  const qf = Q(settings.get().quality);
  const g = new THREE.Group();
  // every skin (bots wear them), with outlines exactly as the game builds them
  for (const k of SKIN_LIST) {
    const inst = createCharacter({ character: 0, hair: 0, primary: PALETTE.green, accent: PALETTE.off, skin: k.id }, qf.outline);
    applySkin(inst, k.id as SkinId);
    g.add(inst.root);
  }
  g.add(buildRegalia());
  // every weapon, plain and with a rarity glow
  for (const w of WEAPON_LIST) for (const r of [0, 3]) for (const o of createWeapon(w, r, 0)) if (o) g.add(o);
  return g;
}

export function ShaderWarmup() {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    let cancelled = false;
    const debug = location.search.includes('debug');
    if (debug) (window as unknown as { __gl: THREE.WebGLRenderer }).__gl = gl;
    const run = async () => {
      if (cancelled) return;
      const t0 = performance.now();
      const warm = kept.get(gl) ?? buildWarmSet();
      kept.set(gl, warm);
      try {
        // 1) main shaders, compiled in parallel where the browser can, lit exactly like the real scene
        await gl.compileAsync(warm, camera, scene);
        if (cancelled) return;
        await gl.compileAsync(scene, camera); // everything already mounted, hidden effect pools included
        if (cancelled) return;
        // 2) shadow-pass shaders are only built by a real draw: hang the set far below the world for two frames
        warm.position.set(0, -5000, 0);
        warm.traverse((o) => { o.frustumCulled = false; });
        scene.add(warm);
        await frame(); await frame();
        scene.remove(warm);
      } catch (e) {
        scene.remove(warm);
        console.warn('shader warm-up skipped', e);
      }
      if (debug) {
        (window as unknown as { __warm?: number }).__warm = gl.info.programs?.length ?? -1;
        console.info(`shaders warmed in ${Math.round(performance.now() - t0)} ms (${gl.info.programs?.length} programs)`);
      }
    };
    // give the world, fighters and effects a moment to mount first
    const t = setTimeout(() => { void run(); }, 150);
    return () => { cancelled = true; clearTimeout(t); };
  }, [gl, scene, camera]);
  return null;
}

/** If the browser drops the GPU context and doesn't hand it back, rebuild the canvas instead of freezing forever. */
export function ContextGuard({ onDead }: { onDead: () => void }) {
  const { gl } = useThree();
  useEffect(() => {
    const el = gl.domElement;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const lost = () => { clearTimeout(timer); timer = setTimeout(onDead, 2500); };
    const back = () => { clearTimeout(timer); };
    el.addEventListener('webglcontextlost', lost);
    el.addEventListener('webglcontextrestored', back);
    return () => { clearTimeout(timer); el.removeEventListener('webglcontextlost', lost); el.removeEventListener('webglcontextrestored', back); };
  }, [gl, onDead]);
  return null;
}
