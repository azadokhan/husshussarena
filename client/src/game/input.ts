import { netDiag, socket } from '../net';
import type { InputFrame } from '../../../shared/types';
import { settings } from './settings';

/** Keyboard/mouse state -> InputFrame sent to the server at a fixed rate. */
export const cam = { yaw: 0, pitch: 0.25, sens: 0.0024, frozen: false }; // frozen: emote wheel open
const keys = new Set<string>();
const edges = { jump: false, dash: false, slide: false, light: false, heavy: false, ab1: false, ab2: false, interact: false };
let lmb = false, rmbHeld = false;
/** Phone controls: joystick + held buttons (merged with keyboard each frame). */
export const touch = { mx: 0, mz: 0, sprint: false, block: false, jh: false, hh: false };
export function touchEdge(k: 'jump' | 'dash' | 'slide' | 'light' | 'heavy' | 'ab1' | 'ab2' | 'interact') { edges[k] = true; if (enabled) send(); }
export function touchLook(dx: number, dy: number) { const k = cam.sens * settings.get().sens * 1.6; cam.yaw -= dx * k; cam.pitch = Math.max(-0.6, Math.min(1.2, cam.pitch + dy * k)); }
let seq = 0;
let enabled = false;

const onKey = (e: KeyboardEvent, down: boolean) => {
  if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
  const k = e.code;
  if (down && !keys.has(k)) {
    if (k === 'Space') edges.jump = true;
    if (k === 'ShiftLeft' || k === 'ShiftRight') edges.dash = true;
    if (k === 'ControlLeft' || k === 'KeyC') edges.slide = true;
    if (k === 'KeyQ') edges.ab1 = true;
    if (k === 'KeyE') edges.ab2 = true;
    if (k === 'KeyF') edges.interact = true;
  }
  const fresh = down && !keys.has(k);
  if (down) keys.add(k); else keys.delete(k);
  if (enabled && (fresh || (!down && k === 'Space')) && ['Space', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'KeyC', 'KeyQ', 'KeyE', 'KeyF'].includes(k)) send();
  if (['Space', 'Tab', 'ControlLeft'].includes(k)) e.preventDefault();
};
const kd = (e: KeyboardEvent) => onKey(e, true);
const ku = (e: KeyboardEvent) => onKey(e, false);
const md = (e: MouseEvent) => {
  if (!document.pointerLockElement || cam.frozen) return;
  if (e.button === 0) { edges.light = true; lmb = true; }
  if (e.button === 2) { edges.heavy = true; rmbHeld = true; }
  if (enabled) send();
};
const mu = (e: MouseEvent) => { if (e.button === 0) lmb = false; if (e.button === 2) { rmbHeld = false; if (enabled) send(); } };
const mm = (e: MouseEvent) => {
  if (!document.pointerLockElement || cam.frozen) return;
  const k = cam.sens * settings.get().sens;
  cam.yaw -= e.movementX * k;
  cam.pitch = Math.max(-0.6, Math.min(1.2, cam.pitch + e.movementY * k));
};
const ctx = (e: Event) => e.preventDefault();
const blur = () => keys.clear();

let timer: number | undefined;
export function startInput() {
  if (enabled) return;
  enabled = true;
  window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
  window.addEventListener('mousedown', md); window.addEventListener('mouseup', mu);
  window.addEventListener('mousemove', mm); window.addEventListener('contextmenu', ctx); window.addEventListener('blur', blur);
  timer = window.setInterval(send, 1000 / 30);
}
export function stopInput() {
  enabled = false;
  window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku);
  window.removeEventListener('mousedown', md); window.removeEventListener('mouseup', mu);
  window.removeEventListener('mousemove', mm); window.removeEventListener('contextmenu', ctx); window.removeEventListener('blur', blur);
  clearInterval(timer);
  keys.clear();
}
export const isDown = (code: string) => keys.has(code);

function send() {
  const f: InputFrame = {
    seq: ++seq,
    mx: Math.max(-1, Math.min(1, (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0) + touch.mx)),
    mz: Math.max(-1, Math.min(1, (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0) + touch.mz)),
    yaw: cam.yaw,
    pitch: cam.pitch * -1 + 0.25, // camera pitch down = looking up-ish; convert to aim pitch (positive = up)
    // Shift: tap = directional dash burst / air dodge, hold = sprint
    sprint: keys.has('ShiftLeft') || keys.has('ShiftRight') || touch.sprint,
    block: keys.has('KeyR') || touch.block,
    jh: keys.has('Space') || touch.jh,
    hh: rmbHeld || touch.hh,
    ...edges,
  };
  netDiag.sentAt.set(f.seq, performance.now());
  if (netDiag.sentAt.size > 120) netDiag.sentAt.delete(f.seq - 120);
  socket.emit('input', f);
  for (const k in edges) (edges as Record<string, boolean>)[k] = false;
}
