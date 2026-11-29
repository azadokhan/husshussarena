// Player-facing settings (graphics quality, mouse sensitivity), persisted per browser.
export type Quality = 'low' | 'medium' | 'high';
export interface Settings { quality: Quality; sens: number; shake: boolean; fov: number; volume: number; motionBlur: boolean; musicVolume: number }

const KEY = 'hha_settings';
const defaults: Settings = { quality: 'high', sens: 1, shake: true, fov: 72, volume: 0.7, motionBlur: true, musicVolume: 0.5 };
const phone = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
if (phone) { defaults.quality = 'low'; defaults.motionBlur = false; }
let cur: Settings = (() => { try { return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return defaults; } })();
const subs = new Set<(s: Settings) => void>();

export const settings = {
  get: () => cur,
  set(p: Partial<Settings>) { cur = { ...cur, ...p }; try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* ignore */ } subs.forEach((f) => f(cur)); },
  sub(f: (s: Settings) => void) { subs.add(f); return () => { subs.delete(f); }; },
};

/** Per-quality feature switches. */
export const Q = (q: Quality) => ({
  shadows: q !== 'low',
  shadowRes: q === 'high' ? 2048 : 1024,
  post: q !== 'low',
  outline: q !== 'low',
  grass: q === 'high' ? 11000 : q === 'medium' ? 4500 : 0,
  dpr: (q === 'high' ? [1, 2] : q === 'medium' ? [1, 1.5] : [0.75, 1]) as [number, number],
  particles: q === 'low' ? 0.5 : 1,
  afterimages: q !== 'low',
});
