// End-of-match podium: the top three fighters in their skins, weapons in hand, celebrating.
import { useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { ContactShadows } from '@react-three/drei';
import * as THREE from 'three';
import type { PodiumEntry } from '../../../shared/types';
import type { RenderPlayer } from '../game/interp';
import { Character } from '../game/Character';
import { meta } from '../net';

const SPOT: Record<number, { x: number; h: number; emote: string }> = {
  1: { x: 0, h: 0.85, emote: 'dance' },
  2: { x: -1.55, h: 0.55, emote: 'cheer' },
  3: { x: 1.55, h: 0.32, emote: 'wave' },
};

function PodiumFighter({ e }: { e: PodiumEntry }) {
  const sp = SPOT[e.place];
  const p = useMemo<RenderPlayer>(() => ({
    id: `podium${e.place}`, n: e.name, bot: e.bot, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, r: 0, mv: 0, ch: 0, ct: 0, rs: 0, lv: 0, hp: 100,
    w: e.w, st: 'idle', an: '', at: 0, k: e.kills, cos: e.cos, cd1: 0, cd2: 0, ab: ['shockwave', 'blink'], em: sp.emote,
    rx: sp.x, ry: sp.h, rz: 0, ryaw: Math.PI + (e.place === 2 ? 0.25 : e.place === 3 ? -0.25 : 0),
  }), [e, sp]);
  return <Character cos={e.cos} weapon={e.w} get={() => p} isYou showTag={false} preview />;
}

export function Podium({ entries }: { entries: PodiumEntry[] }) {
  const top = entries.filter((e) => SPOT[e.place]);
  return (
    <div className="podium">
      <div className="podium-stage">
      <Canvas camera={{ position: [0, 2.3, 6.6], fov: 32 }} onCreated={({ camera }) => camera.lookAt(0, 1.45, 0)} dpr={[1, 2]} gl={{ toneMapping: THREE.NeutralToneMapping, alpha: true }}>
        <hemisphereLight args={['#FFFFFF', '#B9D9A6', 0.95]} />
        <directionalLight position={[3, 6, 5]} intensity={2.1} castShadow />
        <directionalLight position={[-4, 3, -3]} intensity={0.7} color="#E6F6DA" />
        {[1, 2, 3].map((pl) => (
          <mesh key={pl} position={[SPOT[pl].x, SPOT[pl].h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.35, SPOT[pl].h, 1.2]} />
            <meshToonMaterial color={pl === 1 ? '#A8E66A' : pl === 2 ? '#F3F6F2' : '#DDE5DA'} />
          </mesh>
        ))}
        {top.map((e) => <PodiumFighter key={e.id} e={e} />)}
        <ContactShadows position={[0, 0, 0]} opacity={0.3} scale={7} blur={2.4} far={3} color="#202720" />
      </Canvas>
      </div>
      <div className="podium-names">
        {[2, 1, 3].map((pl) => {
          const e = top.find((x) => x.place === pl);
          return (
            <div key={pl} className={`pn p${pl} ${e && e.id === meta.you ? 'you' : ''}`}>
              <i>{pl}</i>
              <b>{e?.name ?? '-'}</b>
              <span>{e ? `${e.kills} elim${e.kills === 1 ? '' : 's'}${e.bot ? ' · bot' : ''}` : ''}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
