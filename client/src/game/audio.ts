// Procedural sound effects (Web Audio). No asset files: every sound is synthesized, so it works offline and in the artifact.
import type { AbilityId, WeaponId } from '../../../shared/constants';
import { settings } from './settings';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let comp: DynamicsCompressorNode | null = null;
let noiseBuf: AudioBuffer | null = null;
const L = { x: 0, y: 0, z: 0 };
let lastPlay = new Map<string, number>();
let onUnlock: (() => void) | null = null;
export function whenAudioUnlocked(f: () => void) { onUnlock = f; }

export function initAudio() {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 4;
      master = ctx.createGain();
      master.gain.value = settings.get().volume;
      master.connect(comp); comp.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      settings.sub((s) => { if (master) master.gain.value = s.volume; });
    }
    if (ctx.state === 'suspended') void ctx.resume();
    onUnlock?.();
  } catch { ctx = null; }
}

export function setListener(x: number, y: number, z: number) { L.x = x; L.y = y; L.z = z; }
export const audioCtx = () => ctx;
export const audioOut = () => master;
export const audioNoise = () => noiseBuf;

/** Distance attenuation + simple stereo pan isn't worth the cost; volume falls off over ~45 m. */
function vol(pos?: { x: number; y: number; z: number }) {
  if (!pos) return 1;
  const d = Math.hypot(pos.x - L.x, pos.y - L.y, pos.z - L.z);
  const k = Math.max(0, 1 - d / 45);
  return k * k;
}
// avoid stacking dozens of identical sounds in one frame
function gate(key: string, ms: number) {
  const now = performance.now();
  if ((lastPlay.get(key) ?? 0) > now - ms) return false;
  lastPlay.set(key, now);
  if (lastPlay.size > 64) lastPlay = new Map();
  return true;
}

function out(v: number, t0: number, a: number, d: number) {
  const g = ctx!.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  g.connect(master!);
  return g;
}
function tone(type: OscillatorType, f0: number, f1: number, dur: number, v: number, delay = 0, a = 0.004) {
  if (!ctx || v < 0.004) return;
  const t0 = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
  o.connect(out(v, t0, a, dur));
  o.start(t0); o.stop(t0 + a + dur + 0.02);
}
function noise(type: BiquadFilterType, f0: number, f1: number, dur: number, v: number, q = 1, delay = 0, a = 0.003) {
  if (!ctx || !noiseBuf || v < 0.004) return;
  const t0 = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter();
  f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t0);
  f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur);
  src.connect(f); f.connect(out(v, t0, a, dur));
  src.start(t0, Math.random() * 0.5); src.stop(t0 + a + dur + 0.02);
}

type P = { x: number; y: number; z: number } | undefined;
export const sfx = {
  ui() { tone('sine', 900, 1200, 0.05, 0.08); },
  whoosh(weight: number, pos?: P) {
    const v = vol(pos) * 0.22;
    if (!gate(`wh${Math.round((pos?.x ?? 0) * 2)}`, 60)) return;
    if (weight > 0.6) noise('bandpass', 250, 900, 0.28, v * 1.2, 1.2);
    else noise('bandpass', 700, 2600 + weight * 800, 0.14 + weight * 0.08, v, 1.6);
  },
  hit(w: WeaponId, dmg: number, pos?: P, mine = false) {
    const v = Math.min(1, vol(pos) + (mine ? 0.35 : 0)) * (0.35 + Math.min(dmg, 34) / 60);
    if (!gate(`hit${w}`, 25)) return;
    const heavy = dmg >= 16;
    // body: a pitched-down thump gives weight
    tone('sine', heavy ? 120 : 170, heavy ? 38 : 60, heavy ? 0.22 : 0.12, v * 0.9);
    noise('lowpass', 2400, 300, 0.07, v * 0.6);
    switch (w) {
      case 'katana': noise('highpass', 5000, 2500, 0.06, v * 0.5); tone('triangle', 2400, 1300, 0.09, v * 0.18); break;
      case 'dual': noise('highpass', 6000, 3000, 0.04, v * 0.45); tone('triangle', 3000, 2000, 0.05, v * 0.12, 0.03); break;
      case 'hammer': tone('sine', 70, 30, 0.35, v * 0.9); noise('lowpass', 900, 120, 0.3, v * 0.6); break;
      case 'staff': tone('square', 420, 900, 0.14, v * 0.12); tone('sine', 640, 1300, 0.16, v * 0.18, 0.02); break;
      case 'axe': noise('bandpass', 1800, 600, 0.1, v * 0.5, 2); tone('triangle', 900, 400, 0.1, v * 0.15); break;
      default: noise('bandpass', 1200, 400, 0.06, v * 0.5, 1.5);
    }
  },
  block(pos?: P) {
    const v = vol(pos) * 0.4;
    if (!gate('blk', 40)) return;
    tone('sine', 1250, 1180, 0.25, v * 0.35); tone('sine', 1720, 1650, 0.2, v * 0.25); noise('highpass', 4000, 2000, 0.04, v * 0.5);
  },
  hitmarker(kill = false) {
    if (kill) { tone('sine', 880, 880, 0.08, 0.16); tone('sine', 1320, 1320, 0.14, 0.14, 0.07); tone('sine', 1760, 1760, 0.2, 0.12, 0.14); }
    else tone('triangle', 2200, 1900, 0.035, 0.07);
  },
  combo(n: number) { tone('sine', 520 + Math.min(n, 12) * 70, 560 + Math.min(n, 12) * 80, 0.07, 0.07); },
  elim(pos?: P) { const v = vol(pos) * 0.4; noise('bandpass', 300, 2500, 0.5, v * 0.5, 0.8); tone('sine', 220, 110, 0.4, v * 0.6); },
  jump(pos?: P) { const v = vol(pos) * 0.12; noise('lowpass', 900, 400, 0.08, v); tone('sine', 280, 460, 0.07, v * 0.5); },
  land(strength: number, pos?: P) { const v = vol(pos) * Math.min(0.45, 0.12 + strength * 0.03); noise('lowpass', 500, 90, 0.16, v); tone('sine', 110, 50, 0.12, v * 0.7); },
  step(pos?: P, alt = false) { const v = vol(pos) * 0.07; noise('bandpass', alt ? 900 : 1100, 300, 0.05, v, 1.2); },
  dash(pos?: P) { const v = vol(pos) * 0.3; noise('bandpass', 400, 3200, 0.2, v, 0.9); tone('sine', 300, 900, 0.12, v * 0.2); },
  pad(pos?: P) { const v = vol(pos) * 0.3; tone('sine', 220, 700, 0.25, v); tone('triangle', 330, 990, 0.2, v * 0.3, 0.02); },
  pickup() { tone('sine', 660, 660, 0.08, 0.12); tone('sine', 990, 990, 0.14, 0.11, 0.07); },
  ability(a: AbilityId | 'slamImpact', pos?: P) {
    const v = vol(pos) * 0.45;
    switch (a) {
      case 'shockwave': tone('sine', 90, 30, 0.45, v); noise('lowpass', 1500, 150, 0.4, v * 0.6); break;
      case 'slamImpact': tone('sine', 70, 25, 0.6, v * 1.1); noise('lowpass', 1000, 80, 0.55, v * 0.8); break;
      case 'slam': noise('bandpass', 300, 1200, 0.25, v * 0.4); break;
      case 'blink': tone('sine', 1600, 220, 0.18, v * 0.4); noise('highpass', 6000, 3000, 0.1, v * 0.25); break;
      case 'tornado': noise('bandpass', 300, 1400, 0.9, v * 0.6, 3); noise('bandpass', 1400, 400, 0.9, v * 0.35, 3, 0.15); break;
      case 'uppercut': noise('bandpass', 400, 2400, 0.2, v * 0.5, 1.4); tone('sine', 200, 600, 0.15, v * 0.4); break;
      case 'grapple': noise('highpass', 2000, 6000, 0.18, v * 0.35); tone('square', 500, 1500, 0.12, v * 0.08); break;
    }
  },
  beep(final = false) { tone('sine', final ? 1046 : 660, final ? 1046 : 660, final ? 0.35 : 0.12, 0.13); if (final) tone('sine', 1568, 1568, 0.35, 0.08); },
  parry(pos?: P) { const v = Math.max(0.5, vol(pos)) * 0.5; tone('sine', 1500, 1450, 0.5, v * 0.4); tone('sine', 2250, 2200, 0.4, v * 0.25); tone('triangle', 3000, 2900, 0.25, v * 0.15); noise('highpass', 5000, 2500, 0.06, v * 0.6); },
  perfect() { tone('sine', 900, 1800, 0.18, 0.12); noise('highpass', 7000, 3000, 0.25, 0.08); },
  finisher(pos?: P) { const v = Math.max(0.55, vol(pos)) * 0.7; tone('sine', 60, 25, 0.7, v); noise('lowpass', 3000, 100, 0.6, v * 0.8); tone('sawtooth', 220, 55, 0.5, v * 0.12); tone('sine', 880, 440, 0.6, v * 0.15, 0.05); },
  chargeStart(pos?: P) { const v = vol(pos) * 0.18; tone('sine', 120, 420, 1.0, v, 0, 0.2); noise('bandpass', 200, 1200, 1.0, v * 0.6, 4); },
  chargeFull() { tone('sine', 880, 880, 0.12, 0.13); tone('sine', 1320, 1320, 0.2, 0.1, 0.06); },
  smash(kind: string, pos?: P) {
    const v = Math.max(0.3, vol(pos)) * 0.6;
    tone('sine', 85, 28, 0.6, v); noise('lowpass', 2000, 90, 0.55, v * 0.8);
    if (kind === 'iaido' || kind === 'pierce') { noise('highpass', 8000, 2000, 0.35, v * 0.5); tone('triangle', 3200, 800, 0.3, v * 0.2); }
    if (kind === 'cyclone' || kind === 'vortex' || kind === 'gust') noise('bandpass', 300, 2000, 0.8, v * 0.6, 2);
    if (kind === 'nova' || kind === 'rising' || kind === 'burst') { tone('square', 300, 1200, 0.3, v * 0.08); tone('sine', 600, 1600, 0.35, v * 0.2); }
  },
  laser(kind: 'bolt' | 'wave' | 'beam' | 'rail' | 'overload', pos?: P) {
    const v = vol(pos);
    if (kind === 'bolt') { tone('square', 1800, 380, 0.11, v * 0.06); tone('sine', 1200, 300, 0.12, v * 0.08); }
    else if (kind === 'wave') { tone('sawtooth', 300, 900, 0.18, v * 0.05); noise('bandpass', 1800, 600, 0.22, v * 0.15, 2); }
    else if (kind === 'beam') { tone('sawtooth', 220, 180, 0.32, v * 0.07); tone('sine', 1400, 900, 0.3, v * 0.08); noise('highpass', 6000, 3000, 0.25, v * 0.08); }
    else if (kind === 'overload') { tone('sawtooth', 160, 150, 0.12, v * 0.035); }
    else { tone('sine', 90, 40, 0.5, v * 0.35); noise('bandpass', 5000, 800, 0.4, v * 0.25, 1.5); tone('sawtooth', 2400, 600, 0.35, v * 0.05); }
  },
  rush(pos?: P) { const v = vol(pos) * 0.3; noise('bandpass', 600, 3500, 0.18, v, 1.2); },
  breaker(pos?: P) { const v = Math.max(0.3, vol(pos)) * 0.4; tone('sine', 300, 1200, 0.3, v * 0.4); noise('bandpass', 2000, 500, 0.4, v * 0.6, 1); },
  orb() { tone('sine', 520, 1040, 0.25, 0.12); tone('sine', 780, 1560, 0.25, 0.08, 0.05); },
  event() { tone('sawtooth', 220, 220, 0.5, 0.05); tone('sine', 440, 440, 0.6, 0.12); tone('sine', 660, 660, 0.7, 0.1, 0.12); tone('sine', 880, 880, 0.8, 0.08, 0.24); },
  respawn(pos?: P) { const v = Math.max(0.3, vol(pos)) * 0.4; tone('sine', 200, 900, 0.6, v * 0.5); noise('highpass', 4000, 8000, 0.5, v * 0.3); },
  lowHp() { tone('sine', 70, 55, 0.12, 0.18); tone('sine', 70, 55, 0.12, 0.13, 0.18); },
};
