// Client-only presentation state: hit-stop timers, camera trauma, local particle requests.
export const fxState = {
  hitstop: new Map<string, number>(), // fighter id -> performance.now() until frozen
  flash: new Map<string, number>(), // fighter id -> flash end time
  hitAnim: new Map<string, number>(), // fighter id -> time a hit reaction was requested
  blockAnim: new Map<string, number>(),
  trauma: 0, // camera shake 0..1
  fovKick: 0,
  slowmo: 0, // seconds of presentation slow-down left (local elimination cam only)
  focus: null as null | { id: string; until: number; target?: string }, // camera cuts to this fighter (dojo demos)
};

export type ParticleKind = 'dust' | 'spark' | 'debris' | 'energy' | 'leaf';
export interface Burst { kind: ParticleKind; x: number; y: number; z: number; n: number; color?: string; speed?: number; size?: number; dirX?: number; dirZ?: number }
export const particleQueue: Burst[] = [];
export const burst = (b: Burst) => { if (particleQueue.length < 200) particleQueue.push(b); };

export function addTrauma(v: number) { fxState.trauma = Math.min(1, fxState.trauma + v); }
