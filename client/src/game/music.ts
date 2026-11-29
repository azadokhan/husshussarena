// Procedural soundtrack (Web Audio, no files). A small step sequencer with two tracks:
// "menu" (calm pad + arpeggio) and "battle" (driving bass and drums) whose layers follow match intensity.
import { audioCtx, audioOut, audioNoise } from './audio';
import { settings } from './settings';

type Track = 'menu' | 'battle' | null;
// Am - F - C - G, as semitone offsets from A2 (110 Hz)
const PROG = [[0, 3, 7], [-4, 0, 3], [3, 7, 10], [-2, 2, 5]];
const BASS = [0, -4, 3, -2];
const hz = (semi: number, oct = 0) => 110 * Math.pow(2, (semi + oct * 12) / 12);

let want: Track = null;
let playing: Track = null;
let timer: number | undefined;
let bus: GainNode | null = null;
let nextT = 0, step = 0;
let target = 0.3, level = 0.3;

function ensureBus() {
  const ctx = audioCtx(), out = audioOut();
  if (!ctx || !out) return null;
  if (!bus) {
    bus = ctx.createGain();
    bus.gain.value = settings.get().musicVolume ?? 0.5;
    bus.connect(out);
    settings.sub((s) => { if (bus) bus.gain.setTargetAtTime(s.musicVolume ?? 0.5, ctx.currentTime, 0.1); });
  }
  return ctx;
}

function note(ctx: AudioContext, type: OscillatorType, f: number, t: number, dur: number, v: number, cutoff = 4000, attack = 0.005) {
  const o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
  o.type = type; o.frequency.value = f;
  lp.type = 'lowpass'; lp.frequency.value = cutoff;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(lp); lp.connect(g); g.connect(bus!);
  o.start(t); o.stop(t + dur + 0.05);
}
function kick(ctx: AudioContext, t: number, v: number) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.16);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
  o.connect(g); g.connect(bus!); o.start(t); o.stop(t + 0.3);
}
function hiss(ctx: AudioContext, t: number, f: number, dur: number, v: number, type: BiquadFilterType = 'highpass') {
  const buf = audioNoise(); if (!buf) return;
  const s = ctx.createBufferSource(), flt = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = buf; flt.type = type; flt.frequency.value = f;
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(flt); flt.connect(g); g.connect(bus!);
  s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
}

function schedule() {
  const ctx = ensureBus();
  if (!ctx || !playing) return;
  level += (target - level) * 0.08;
  const bpm = playing === 'menu' ? 92 : 128 + level * 16;
  const s16 = 60 / bpm / 4;
  while (nextT < ctx.currentTime + 0.15) {
    const t = nextT, bar = Math.floor(step / 16) % 4, s = step % 16, chord = PROG[bar];
    if (playing === 'menu') {
      if (s === 0) for (const n of chord) note(ctx, 'triangle', hz(n, 1), t, s16 * 16, 0.035, 1400, 0.35);
      if (s % 2 === 0) { const n = chord[(s / 2) % 3] + (s >= 8 ? 12 : 0); note(ctx, 'sine', hz(n, 2), t, s16 * 3, 0.05, 3000); }
      if (s === 0 || s === 8) kick(ctx, t, 0.22);
      if (s % 4 === 2) hiss(ctx, t, 8000, 0.05, 0.025);
    } else {
      // battle: bass 8ths, four-on-the-floor kick, snare on 2 & 4, hats; lead arp at high intensity
      if (s % 2 === 0) note(ctx, 'sawtooth', hz(BASS[bar], s % 4 === 0 ? 0 : 1), t, s16 * 1.8, 0.07, 500 + level * 900);
      if (s % 4 === 0) kick(ctx, t, 0.4);
      if (s === 4 || s === 12) hiss(ctx, t, 1800, 0.16, 0.12, 'bandpass');
      if (level > 0.35 ? true : s % 2 === 0) hiss(ctx, t, 9000, s % 2 ? 0.03 : 0.05, level > 0.55 ? 0.035 : 0.025);
      if (s === 0) for (const n of chord) note(ctx, 'triangle', hz(n, 1), t, s16 * 16, 0.018 + level * 0.012, 1100, 0.2);
      if (level > 0.7) { const n = chord[s % 3] + 12 + (s % 8 >= 4 ? 12 : 0); note(ctx, 'square', hz(n, 1), t, s16 * 0.9, 0.022, 2600); }
      if (level > 0.85 && s === 14) hiss(ctx, t, 600, 0.25, 0.05, 'lowpass');
    }
    nextT += s16; step++;
  }
}

export const music = {
  /** Ask for a track; starts as soon as audio is unlocked by a click. */
  play(track: Track) {
    want = track;
    const ctx = ensureBus();
    if (!ctx || track === playing) return;
    playing = track; step = 0; nextT = ctx.currentTime + 0.1;
    clearInterval(timer);
    if (track) timer = window.setInterval(schedule, 40);
  },
  /** 0..1: how hot the match is (zone closing, last few fighters). */
  intensity(v: number) { target = Math.max(0, Math.min(1, v)); },
  /** Call after audio unlock so a requested track begins. */
  resume() { if (want && want !== playing) music.play(want); },
};
