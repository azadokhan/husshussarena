import { useMemo } from 'react';
import * as THREE from 'three';
import type { WeaponId } from '../../../shared/constants';

export const toon = (color: string, emissive?: string) => {
  const m = new THREE.MeshToonMaterial({ color });
  if (emissive) { m.emissive = new THREE.Color(emissive); m.emissiveIntensity = 0.6; }
  return m;
};

const matCache = new Map<string, THREE.Material>();
export function mat(color: string, emissive?: string) {
  const k = color + (emissive ?? '');
  let m = matCache.get(k);
  if (!m) { m = toon(color, emissive); matCache.set(k, m); }
  return m;
}

/** Stylized weapon models, held along -Y of the hand (blade pointing "down" the arm, rotated by the hand group). */
export function WeaponModel({ w }: { w: WeaponId }) {
  const steel = mat('#E9EEF0'), dark = mat('#202720'), wood = mat('#8A6A47');
  switch (w) {
    case 'katana':
      return (
        <group>
          <mesh material={dark} position={[0, 0.12, 0]}><cylinderGeometry args={[0.03, 0.03, 0.26, 8]} /></mesh>
          <mesh material={mat('#A8E66A')} position={[0, -0.02, 0]}><cylinderGeometry args={[0.07, 0.07, 0.03, 12]} /></mesh>
          <mesh material={steel} position={[0, -0.55, 0]}><boxGeometry args={[0.025, 1.05, 0.07]} /></mesh>
        </group>
      );
    case 'dual':
      return (
        <group>
          <mesh material={dark} position={[0, 0.06, 0]}><cylinderGeometry args={[0.03, 0.03, 0.14, 8]} /></mesh>
          <mesh material={mat('#7FD1C1', '#7FD1C1')} position={[0, -0.32, 0]}><boxGeometry args={[0.02, 0.6, 0.08]} /></mesh>
        </group>
      );
    case 'hammer':
      return (
        <group>
          <mesh material={wood} position={[0, -0.35, 0]}><cylinderGeometry args={[0.035, 0.04, 1.1, 8]} /></mesh>
          <mesh material={mat('#5A6260')} position={[0, -0.95, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.2, 0.2, 0.55, 10]} /></mesh>
          <mesh material={mat('#C9A15B')} position={[0, -0.95, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.21, 0.21, 0.08, 10]} /></mesh>
        </group>
      );
    case 'staff':
      return (
        <group>
          <mesh material={mat('#F3F6F2')} position={[0, -0.3, 0]}><cylinderGeometry args={[0.03, 0.03, 1.8, 8]} /></mesh>
          <mesh material={mat('#9FD8FF', '#9FD8FF')} position={[0, -1.25, 0]}><icosahedronGeometry args={[0.13, 1]} /></mesh>
          <mesh material={mat('#A8E66A')} position={[0, -1.1, 0]}><torusGeometry args={[0.12, 0.02, 6, 16]} /></mesh>
        </group>
      );
    case 'axe':
      return (
        <group>
          <mesh material={wood} position={[0, -0.35, 0]}><cylinderGeometry args={[0.035, 0.035, 1.0, 8]} /></mesh>
          <mesh material={mat('#E6896A')} position={[0.18, -0.75, 0]}><boxGeometry args={[0.36, 0.38, 0.04]} /></mesh>
          <mesh material={steel} position={[0.37, -0.75, 0]}><boxGeometry args={[0.04, 0.44, 0.05]} /></mesh>
        </group>
      );
    default:
      return null;
  }
}

/** Hair styles built from smooth primitives. */
export function Hair({ style, color }: { style: number; color: string }) {
  const m = mat(color);
  const spikes = useMemo(() => Array.from({ length: 9 }, (_, i) => {
    const a = (i / 9) * Math.PI * 2;
    return { x: Math.cos(a) * 0.13, z: Math.sin(a) * 0.13 + 0.04, rx: Math.sin(a) * 0.9, rz: -Math.cos(a) * 0.9 };
  }), []);
  return (
    <group>
      <mesh material={m} position={[0, 0.06, 0.02]} scale={[1.05, 0.85, 1.08]}><sphereGeometry args={[0.24, 20, 14, 0, Math.PI * 2, 0, Math.PI / 1.8]} /></mesh>
      {style === 0 && spikes.map((s, i) => (
        <mesh key={i} material={m} position={[s.x, 0.2, s.z]} rotation={[s.rx, 0, s.rz]}><coneGeometry args={[0.07, 0.24, 6]} /></mesh>
      ))}
      {style === 1 && (
        <group>
          <mesh material={m} position={[0, 0.05, 0.26]} rotation={[0.5, 0, 0]}><capsuleGeometry args={[0.07, 0.32, 4, 8]} /></mesh>
          <mesh material={mat('#A8E66A')} position={[0, 0.17, 0.2]}><torusGeometry args={[0.06, 0.02, 6, 12]} /></mesh>
        </group>
      )}
      {style === 2 && <mesh material={m} position={[0, -0.05, 0.03]} scale={[1.12, 1, 1.12]}><cylinderGeometry args={[0.25, 0.26, 0.28, 18, 1, true]} /></mesh>}
      {style === 3 && <mesh material={m} position={[0, 0.28, 0.06]}><sphereGeometry args={[0.1, 12, 10]} /></mesh>}
      {style === 4 && (
        <mesh material={m} position={[0.05, 0.14, -0.14]} rotation={[-0.9, 0.3, 0.2]} scale={[1.4, 0.4, 1]}><coneGeometry args={[0.18, 0.4, 8]} /></mesh>
      )}
    </group>
  );
}
