// Dojo curriculum: Master Midori's lessons, goals and scripted demonstrations.
// Goals are checked on the client from authoritative server events; demos run on the server as scripted inputs.
import type { WeaponId } from './constants';
import type { InputFrame } from './types';

export const MASTER_NAME = 'Master Midori';

export type GoalKind =
  | 'doubleJump' | 'dash' | 'slide' | 'wallJump' | 'slideJump' | 'pickup'
  | 'chain' | 'rush' | 'smash' | 'fullSmash' | 'parry' | 'perfect' | 'airHit' | 'dashCancel' | 'counterHit' | 'spar';
export interface Goal { kind: GoalKind; n: number; label: string }
export type MasterMode = 'idle' | 'attack' | 'spar' | 'demo';

export interface Lesson {
  id: string;
  title: string;
  tag: 'Movement' | 'Basics' | 'Defence' | 'Combo' | 'Exam';
  weapon?: WeaponId; // equipped for you when the lesson starts
  lines: string[]; // what the Master says before you try
  demo?: DemoId; // what the Master shows you (on a dummy)
  master: Exclude<MasterMode, 'demo'>; // what the Master does while you practise
  goals: Goal[];
  keys: string; // control reminder
  praise: string;
}

export type DemoId = 'chain' | 'rush' | 'smash' | 'skybreaker' | 'phantom' | 'harvest' | 'movement';
type Step = { at: number; dur?: number; inp: Partial<InputFrame> };
export interface Demo { weapon: WeaponId; start: 'near' | 'far'; length: number; steps: Step[] }

// times in seconds from the start of the demo; edges (light/heavy/jump/dash) fire once at `at`
export const DEMOS: Record<DemoId, Demo> = {
  movement: { weapon: 'fists', start: 'far', length: 3.2, steps: [
    { at: 0.1, dur: 0.8, inp: { mz: 1, sprint: true } }, { at: 0.3, inp: { jump: true, jh: true } }, { at: 0.6, inp: { jump: true, jh: true } }, { at: 0.6, dur: 0.6, inp: { jh: true } },
    { at: 1.5, dur: 0.6, inp: { mz: -1 } }, { at: 1.55, inp: { dash: true } }, { at: 2.3, dur: 0.6, inp: { mz: 1, sprint: true } }, { at: 2.45, inp: { slide: true } },
  ] },
  chain: { weapon: 'katana', start: 'near', length: 2.4, steps: [
    { at: 0.2, inp: { light: true } }, { at: 0.55, inp: { light: true } }, { at: 0.9, inp: { light: true } }, { at: 1.25, inp: { light: true } },
  ] },
  rush: { weapon: 'katana', start: 'far', length: 2.2, steps: [
    { at: 0.1, dur: 0.9, inp: { mz: 1, sprint: true } }, { at: 0.75, inp: { light: true } }, { at: 1.3, inp: { light: true } },
  ] },
  smash: { weapon: 'hammer', start: 'near', length: 3.0, steps: [
    { at: 0.2, inp: { heavy: true, hh: true } }, { at: 0.2, dur: 1.45, inp: { hh: true } },
  ] },
  skybreaker: { weapon: 'gauntlets', start: 'near', length: 3.0, steps: [
    { at: 0.15, inp: { light: true } }, { at: 0.42, inp: { light: true } }, { at: 0.69, inp: { light: true } }, { at: 0.96, inp: { light: true } },
    { at: 1.25, inp: { jump: true, jh: true } }, { at: 1.25, dur: 0.5, inp: { jh: true, mz: 1 } }, { at: 1.45, inp: { light: true } }, { at: 1.75, inp: { light: true } }, { at: 2.05, inp: { light: true } },
  ] },
  phantom: { weapon: 'katana', start: 'near', length: 2.6, steps: [
    { at: 0.15, inp: { light: true } }, { at: 0.5, inp: { light: true } }, { at: 0.9, inp: { mz: -1, dash: true } }, { at: 0.9, dur: 0.2, inp: { mz: -1 } },
    { at: 1.15, dur: 0.4, inp: { mz: 1, sprint: true } }, { at: 1.2, inp: { light: true } },
  ] },
  harvest: { weapon: 'scythe', start: 'near', length: 3.6, steps: [
    { at: 0.15, inp: { light: true } }, { at: 0.6, inp: { light: true } }, { at: 1.1, inp: { heavy: true, hh: true } }, { at: 1.1, dur: 1.3, inp: { hh: true } },
  ] },
};

export const LESSONS: Lesson[] = [
  {
    id: 'move1', title: 'First Steps', tag: 'Movement', master: 'idle', demo: 'movement',
    lines: ['Welcome to the Midori Dojo. I am Master Midori.', 'A fighter who cannot move is a fighter who cannot win. Watch my feet.', 'Jump twice in the air, dash with a tap of Shift, and slide with Ctrl while running.'],
    goals: [{ kind: 'doubleJump', n: 2, label: 'Double jump' }, { kind: 'dash', n: 3, label: 'Dash' }, { kind: 'slide', n: 2, label: 'Slide' }],
    keys: 'Space ×2 double jump · tap Shift dash · Ctrl while running slide', praise: 'Light on your feet. Good.',
  },
  {
    id: 'move2', title: 'Walls and Momentum', tag: 'Movement', master: 'idle',
    lines: ['Walls are not obstacles. They are stairs.', 'Jump at a column, then press Space again while touching it to kick off.', 'And when you slide, jump out of it. A slide-jump keeps all your speed.'],
    goals: [{ kind: 'wallJump', n: 1, label: 'Wall jump off a column' }, { kind: 'slideJump', n: 1, label: 'Slide-jump' }],
    keys: 'Jump into a column, Space again · Ctrl slide → Space', praise: 'You move like the wind through the bamboo.',
  },
  {
    id: 'rack', title: 'Choose a Blade', tag: 'Basics', master: 'idle',
    lines: ['On the west wall is my weapon rack. Sixteen ways to fight.', 'Walk up to one and press F. You can swap any time.'],
    goals: [{ kind: 'pickup', n: 1, label: 'Pick up a weapon' }],
    keys: 'F pick up / swap', praise: 'A fine choice. Every weapon is a different teacher.',
  },
  {
    id: 'chain', title: 'The Chain', tag: 'Basics', weapon: 'katana', master: 'idle', demo: 'chain',
    lines: ['Your katana flows in a chain of four cuts. Watch the rhythm.', 'Click steadily. Not too fast, not too slow. Let each cut finish.', 'Land a full four-hit chain on a training dummy.'],
    goals: [{ kind: 'chain', n: 4, label: 'Land a 4-hit combo' }],
    keys: 'LMB × 4 in rhythm', praise: 'Four cuts, one breath.',
  },
  {
    id: 'rush', title: 'Rush Strike', tag: 'Basics', weapon: 'katana', master: 'idle', demo: 'rush',
    lines: ['Distance is the enemy of the impatient. Close it.', 'Sprint with Shift held, then attack. You will lunge forward with a rush strike.'],
    goals: [{ kind: 'rush', n: 2, label: 'Land rush strikes' }],
    keys: 'Hold Shift to sprint → LMB', praise: 'They never saw you coming.',
  },
  {
    id: 'smash', title: 'The Huss-Smash', tag: 'Basics', weapon: 'hammer', master: 'idle', demo: 'smash',
    lines: ['Now, power. Every weapon hides a Huss-Smash.', 'Hold the right mouse button. The ring under you fills. When it flashes white, release.', 'Each weapon’s smash is different. With the hammer, the earth itself splits.'],
    goals: [{ kind: 'fullSmash', n: 1, label: 'Land a fully charged Huss-Smash' }],
    keys: 'Hold RMB until the ring turns white → release', praise: 'The ground will remember that.',
  },
  {
    id: 'parry', title: 'Read the Blade', tag: 'Defence', weapon: 'katana', master: 'attack',
    lines: ['Attack is half of fighting. Now I will attack you.', 'Do not hold your guard. Raise it with R the instant before my blade lands.', 'A perfect parry staggers me and opens a counter window.'],
    goals: [{ kind: 'parry', n: 3, label: 'Parry the Master' }],
    keys: 'Tap R just before the hit lands', praise: 'You read me like an open scroll.',
  },
  {
    id: 'dodge', title: 'Ghost Step', tag: 'Defence', master: 'attack',
    lines: ['Some blows cannot be blocked. Those you must pass through.', 'Dash into my swing as it lands. If your timing is true, you become a ghost.', 'A perfect dodge resets your dash and powers up your next strike.'],
    goals: [{ kind: 'perfect', n: 2, label: 'Perfect-dodge an attack' }],
    keys: 'Tap Shift into the swing as it lands', praise: 'I struck only air.',
  },
  {
    id: 'skybreaker', title: 'Combo: Sky Breaker', tag: 'Combo', weapon: 'gauntlets', master: 'idle', demo: 'skybreaker',
    lines: ['Now the fun begins. Thunder Gauntlets, my favourite.', 'Four punches: the fourth is a launcher. Jump after them and keep punching in the air.', 'Watch closely.'],
    goals: [{ kind: 'airHit', n: 2, label: 'Hit a dummy while you are both airborne' }],
    keys: 'LMB ×4 → Space → LMB LMB', praise: 'Sky Breaker! The clouds bow to you.',
  },
  {
    id: 'phantom', title: 'Combo: Phantom Cancel', tag: 'Combo', weapon: 'katana', master: 'idle', demo: 'phantom',
    lines: ['Masters never finish a swing they do not need.', 'Two cuts, then dash out to cancel the recovery, then strike again from the dash as a rush.', 'It looks like you teleported. Try it.'],
    goals: [{ kind: 'dashCancel', n: 1, label: 'Light → dash-cancel → rush hit' }],
    keys: 'LMB LMB → Shift → LMB', praise: 'A phantom. Beautiful.',
  },
  {
    id: 'harvest', title: 'Combo: Reaper’s Harvest', tag: 'Combo', weapon: 'scythe', master: 'idle', demo: 'harvest',
    lines: ['The scythe pulls instead of pushes. Your enemies come to you.', 'Hook them with two light swings, then hold for the Soul Harvest smash.'],
    goals: [{ kind: 'chain', n: 2, label: 'Hook with a 2-hit combo' }, { kind: 'smash', n: 1, label: 'Finish with Soul Harvest' }],
    keys: 'LMB LMB → hold RMB → release', praise: 'The harvest is in.',
  },
  {
    id: 'riposte', title: 'Combo: Riposte', tag: 'Combo', weapon: 'rapier', master: 'attack',
    lines: ['The rapier is patient. It waits for you to strike first.', 'Parry my attack, then hit me back while the counter window glows.', 'A rapier counter deals more than double damage.'],
    goals: [{ kind: 'counterHit', n: 2, label: 'Parry, then land a counter hit' }],
    keys: 'R just before impact → LMB while "Counter ready"', praise: 'Touché.',
  },
  {
    id: 'exam', title: 'Final Exam: Spar', tag: 'Exam', master: 'spar',
    lines: ['You have learned everything I can tell you. Now show me.', 'Take any weapon and fight me for real. Bring me to my knees.'],
    goals: [{ kind: 'spar', n: 1, label: 'Defeat Master Midori in a spar' }],
    keys: 'Everything you know', praise: 'I have nothing left to teach you. You are a true Huss fighter.',
  },
];
