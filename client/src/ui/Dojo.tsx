import { useEffect, useRef, useState } from 'react';
import { WEAPONS, WEAPON_LIST, type WeaponId } from '../../../shared/constants';
import { DEMOS, LESSONS, MASTER_NAME, type GoalKind, type Lesson } from '../../../shared/dojo';
import type { FxEvent, PlayerSnap, Snapshot } from '../../../shared/types';
import { latest, meta, snapSubs, socket } from '../net';
import { view } from '../game/interp';
import { fxState } from '../game/fxState';
import { sfx } from '../game/audio';
import { WeaponIcon } from './icons';

const DONE_KEY = 'hha_dojo_done';
const loadDone = (): string[] => { try { return JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]'); } catch { return []; } };
const cmd = (m: Record<string, unknown>) => socket.emit('dojo', m);

/** Tracks the student's actions from authoritative snapshots and fx, and reports goal progress. */
function useTracker(onEvent: (k: GoalKind, value?: number) => void) {
  const ref = useRef(onEvent);
  ref.current = onEvent;
  useEffect(() => {
    const st = { st: '', an: '', at: 0, lastSlide: -9, lastDash: -9, lastLightHit: -9, lastHit: -9, combo: 0, smashPow: 0, smashT: -9 };
    const fire = (k: GoalKind, v?: number) => ref.current(k, v);
    const onSnap = (s: Snapshot) => {
      const now = performance.now() / 1000;
      const me = s.players.find((p) => p.id === meta.you);
      if (me) {
        if (me.st !== st.st) {
          if (me.st === 'dash') { fire('dash'); st.lastDash = now; }
          if (me.st === 'slide') { fire('slide'); st.lastSlide = now; }
        }
        const newAnim = me.an !== st.an || me.at + 0.02 < st.at;
        if (newAnim && me.an === 'flip') { if (now - st.lastSlide < 0.6) fire('slideJump'); else fire('doubleJump'); }
        if (newAnim && me.an === 'walljump') fire('wallJump');
        st.st = me.st; st.an = me.an; st.at = me.at;
      }
      for (const e of s.fx) onFx(e, me, now);
    };
    const onFx = (e: FxEvent, me: PlayerSnap | undefined, now: number) => {
      if (e.t === 'pickup' && e.a === meta.you) fire('pickup');
      if (e.t === 'parry' && e.a === meta.you) fire('parry');
      if (e.t === 'perfect' && e.a === meta.you) fire('perfect');
      if (e.t === 'event' && e.k === 'yield' && e.a === meta.you) fire('spar');
      if (e.t === 'smash' && e.a === meta.you) { st.smashPow = e.d ?? 0; st.smashT = now; }
      if ((e.t === 'hit' || e.t === 'finisher') && e.a === meta.you) {
        st.combo = now - st.lastHit < 1.5 ? st.combo + 1 : 1;
        st.lastHit = now;
        fire('chain', st.combo);
        if (e.k === 'rush') { fire('rush'); if (now - st.lastLightHit < 1.8 && st.lastDash > st.lastLightHit) fire('dashCancel'); }
        if (e.k === 'light') st.lastLightHit = now;
        if (e.k === 'smash' || e.k === 'smashAoE') { fire('smash'); if (now - st.smashT < 2.5 && st.smashPow >= 99) fire('fullSmash'); }
        const vic = e.v ? view.get(e.v) : undefined, mine = view.get(meta.you);
        if (vic && mine && vic.ry > 1.2 && mine.ry > 1.2) fire('airHit');
        if (me && (me.ct ?? 0) > 0) fire('counterHit');
      }
    };
    snapSubs.add(onSnap);
    return () => { snapSubs.delete(onSnap); };
  }, []);
}

type Phase = 'talk' | 'demo' | 'practice' | 'done' | 'graduated';

export function DojoOverlay({ kind, onLeave }: { kind: 'tutorial' | 'free'; onLeave: () => void }) {
  return kind === 'tutorial' ? <Tutorial onLeave={onLeave} /> : <FreePractice onLeave={onLeave} />;
}

// ---------------------------------------------------------------- Tutorial
function Tutorial({ onLeave }: { onLeave: () => void }) {
  const [done, setDone] = useState<string[]>(loadDone);
  const [idx, setIdx] = useState(() => { const d = loadDone(); const i = LESSONS.findIndex((l) => !d.includes(l.id)); return i < 0 ? 0 : i; });
  const [phase, setPhase] = useState<Phase>('talk');
  const [line, setLine] = useState(0);
  const [prog, setProg] = useState<number[]>([]);
  const [shown, setShown] = useState('');
  const [list, setList] = useState(false);
  const lesson: Lesson = LESSONS[idx];
  const progRef = useRef(prog); progRef.current = prog;
  const phaseRef = useRef(phase); phaseRef.current = phase;
  const idxRef = useRef(idx); idxRef.current = idx;

  // start a lesson: equip, reset Master
  useEffect(() => {
    setPhase('talk'); setLine(0); setProg(lesson.goals.map(() => 0));
    cmd({ kind: 'master', mode: 'idle' });
    if (lesson.weapon) cmd({ kind: 'equip', w: lesson.weapon });
    cmd({ kind: 'dummies', mode: 'idle' });
  }, [idx]); // eslint-disable-line react-hooks/exhaustive-deps

  // typewriter for the Master's lines
  const text = phase === 'done' ? lesson.praise : phase === 'graduated' ? 'You have completed my training. Come back any time to practise.' : lesson.lines[Math.min(line, lesson.lines.length - 1)];
  useEffect(() => {
    let i = 0; setShown('');
    const t = setInterval(() => { i += 2; setShown(text.slice(0, i)); if (i >= text.length) clearInterval(t); }, 22);
    return () => clearInterval(t);
  }, [text]);

  const startPractice = () => { setPhase('practice'); cmd({ kind: 'master', mode: lesson.master }); };
  const playDemo = () => {
    if (!lesson.demo) return startPractice();
    setPhase('demo'); cmd({ kind: 'master', mode: 'demo', demo: lesson.demo });
    setTimeout(() => { if (phaseRef.current === 'demo') startPractice(); }, (DEMOS[lesson.demo].length + 20) * 1000);
  };
  const advance = () => {
    if (phase === 'talk') {
      if (shown.length < text.length) { setShown(text); return; }
      if (line < lesson.lines.length - 1) setLine(line + 1); else playDemo();
    } else if (phase === 'done') {
      if (idx < LESSONS.length - 1) setIdx(idx + 1); else setPhase('graduated');
    } else if (phase === 'graduated') onLeave();
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.code === 'Enter' || e.code === 'KeyN') { e.preventDefault(); advance(); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  // the server tells us when the Master's demonstration has finished
  useEffect(() => {
    const onSnap = (sn: Snapshot) => { if (phaseRef.current === 'demo' && sn.fx.some((e) => e.t === 'event' && e.k === 'demoEnd')) setTimeout(() => { if (phaseRef.current === 'demo') { setPhase('practice'); cmd({ kind: 'master', mode: LESSONS[idxRef.current].master }); } }, 400); };
    snapSubs.add(onSnap);
    return () => { snapSubs.delete(onSnap); };
  }, []);
  useTracker((k, v) => {
    if (phaseRef.current !== 'practice') return;
    const next = progRef.current.slice();
    let changed = false;
    lesson.goals.forEach((g, i) => {
      if (g.kind !== k || next[i] >= g.n) return;
      next[i] = k === 'chain' ? Math.max(next[i], Math.min(g.n, v ?? 1)) : next[i] + 1;
      changed = true;
    });
    if (!changed) return;
    setProg(next);
    sfx.combo(2);
    if (lesson.goals.every((g, i) => next[i] >= g.n)) {
      setPhase('done'); sfx.hitmarker(true); cmd({ kind: 'master', mode: 'idle' });
      const d = Array.from(new Set([...done, lesson.id])); setDone(d);
      try { localStorage.setItem(DONE_KEY, JSON.stringify(d)); } catch { /* ignore */ }
    }
  });

  return (
    <div className="dojo">
      <div className="dojo-top">
        <button className="dojo-lesson-btn" onClick={() => { document.exitPointerLock?.(); setList(!list); }}>
          <span>Lesson {idx + 1} / {LESSONS.length} · {lesson.tag}</span><b>{lesson.title}</b>
        </button>
        <div className="dojo-steps">{LESSONS.map((l, i) => <i key={l.id} className={`${done.includes(l.id) ? 'done' : ''} ${i === idx ? 'cur' : ''}`} />)}</div>
        <button className="btn ghost small" onClick={onLeave}>Leave dojo</button>
      </div>
      {list && (
        <div className="dojo-list">
          {LESSONS.map((l, i) => (
            <button key={l.id} className={`${i === idx ? 'cur' : ''} ${done.includes(l.id) ? 'done' : ''}`} onClick={() => { setIdx(i); setList(false); }}>
              <em>{l.tag}</em><b>{l.title}</b>{done.includes(l.id) && <span>✓</span>}
            </button>
          ))}
        </div>
      )}

      {(phase === 'practice' || phase === 'done') && (
        <div className="dojo-goals">
          <div className="dg-head">{phase === 'done' ? 'Lesson complete' : 'Objectives'}</div>
          {lesson.goals.map((g, i) => {
            const v = prog[i] ?? 0;
            return (
              <div key={i} className={`dg ${v >= g.n ? 'ok' : ''}`}>
                <i>{v >= g.n ? '✓' : ''}</i><span>{g.label}</span><b>{Math.min(v, g.n)}/{g.n}</b>
              </div>
            );
          })}
          <div className="dg-keys">{lesson.keys}</div>
          {phase === 'practice' && (
            <div className="dg-actions">
              {lesson.demo && <button className="btn ghost small" onClick={() => { document.exitPointerLock?.(); setPhase('demo'); cmd({ kind: 'master', mode: 'demo', demo: lesson.demo }); setTimeout(() => { if (phaseRef.current === 'demo') startPractice(); }, (DEMOS[lesson.demo!].length + 20) * 1000); }}>Show me again</button>}
              <button className="btn ghost small" onClick={() => { setPhase('done'); cmd({ kind: 'master', mode: 'idle' }); }}>Skip</button>
            </div>
          )}
        </div>
      )}

      {phase !== 'practice' && (
        <div className={`dojo-dialog ${phase === 'demo' ? 'demo' : ''}`} onClick={advance}>
          <div className="dd-portrait"><MasterGlyph /></div>
          <div className="dd-body">
            <div className="dd-name">{MASTER_NAME}{phase === 'demo' && <em>Demonstrating</em>}</div>
            <p>{phase === 'demo' ? 'Watch closely…' : shown}</p>
            {phase !== 'demo' && <div className="dd-next">{phase === 'done' ? (idx < LESSONS.length - 1 ? 'Enter · next lesson' : 'Enter · finish') : phase === 'graduated' ? 'Enter · leave the dojo' : line < lesson.lines.length - 1 ? 'Enter · continue' : lesson.demo ? 'Enter · watch the demonstration' : 'Enter · begin'}</div>}
          </div>
        </div>
      )}
    </div>
  );
}

function MasterGlyph() {
  return (
    <svg viewBox="0 0 48 48" width="44" height="44">
      <circle cx="24" cy="24" r="23" fill="#202720" />
      <path d="M10 22 L24 9 L38 22 Z" fill="#A8E66A" />
      <circle cx="24" cy="26" r="8" fill="#F3F6F2" />
      <path d="M16 30 C18 42 30 42 32 30 C29 34 19 34 16 30 Z" fill="#FFFFFF" />
      <circle cx="21" cy="25.5" r="1.2" fill="#202720" /><circle cx="27" cy="25.5" r="1.2" fill="#202720" />
    </svg>
  );
}

// ---------------------------------------------------------------- Free practice
function FreePractice({ onLeave }: { onLeave: () => void }) {
  const [master, setMaster] = useState<'idle' | 'attack' | 'spar'>('idle');
  const [guard, setGuard] = useState(false);
  const [open, setOpen] = useState(true);
  const [stats, setStats] = useState({ combo: 0, best: 0, dmg: 0, dps: 0, last: 0 });
  const hits = useRef<{ t: number; d: number }[]>([]);
  const comboRef = useRef({ n: 0, t: -9, best: 0, total: 0 });
  useEffect(() => {
    const onSnap = (s: Snapshot) => {
      const now = performance.now() / 1000;
      for (const e of s.fx) {
        if ((e.t === 'hit' || e.t === 'finisher') && e.a === meta.you) {
          const c = comboRef.current;
          c.n = now - c.t < 1.5 ? c.n + 1 : 1; c.t = now; c.best = Math.max(c.best, c.n); c.total += e.d ?? 0;
          hits.current.push({ t: now, d: e.d ?? 0 });
        }
        if (e.t === 'event' && e.k === 'yield' && e.a === meta.you) setMaster('idle');
      }
    };
    snapSubs.add(onSnap);
    const t = setInterval(() => {
      const now = performance.now() / 1000;
      hits.current = hits.current.filter((h) => now - h.t < 5);
      const c = comboRef.current;
      setStats({ combo: now - c.t < 1.5 ? c.n : 0, best: c.best, dmg: c.total, dps: Math.round(hits.current.reduce((a, h) => a + h.d, 0) / 5), last: c.n });
    }, 200);
    return () => { snapSubs.delete(onSnap); clearInterval(t); };
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.code === 'Digit1') { setMaster('idle'); cmd({ kind: 'master', mode: 'idle' }); }
      if (e.code === 'Digit2') { setMaster('attack'); cmd({ kind: 'master', mode: 'attack' }); }
      if (e.code === 'Digit3') { setMaster('spar'); cmd({ kind: 'master', mode: 'spar' }); }
      if (e.code === 'KeyG') setGuard((g) => { cmd({ kind: 'dummies', mode: g ? 'idle' : 'block' }); return !g; });
      if (e.code === 'Backquote') cmd({ kind: 'reset' });
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  const me = latest()?.players.find((p) => p.id === meta.you);
  return (
    <div className="dojo">
      <div className="dojo-top">
        <div className="dojo-lesson-btn static"><span>Midori Dojo</span><b>Free Practice</b></div>
        <button className="btn ghost small" onClick={() => { document.exitPointerLock?.(); setOpen(!open); }}>{open ? 'Hide panel' : 'Show panel'}</button>
        <button className="btn ghost small" onClick={onLeave}>Leave dojo</button>
      </div>
      <div className="dojo-readout">
        <div><b>{stats.combo}</b><span>combo</span></div>
        <div><b>{stats.best}</b><span>best combo</span></div>
        <div><b>{stats.dps}</b><span>dmg / sec</span></div>
        <div><b>{Math.round(stats.dmg)}</b><span>total dmg</span></div>
      </div>
      {open && (
        <div className="dojo-panel">
          <div className="dp-sec">Master Midori</div>
          <div className="seg wide">{(['idle', 'attack', 'spar'] as const).map((m, i) => <button key={m} className={master === m ? 'active' : ''} onClick={() => { setMaster(m); cmd({ kind: 'master', mode: m }); }}>{['Watch', 'Attack me', 'Spar'][i]}<small>{i + 1}</small></button>)}</div>
          <div className="dp-sec">Training dummies</div>
          <div className="seg wide"><button className={!guard ? 'active' : ''} onClick={() => { setGuard(false); cmd({ kind: 'dummies', mode: 'idle' }); }}>Stand</button><button className={guard ? 'active' : ''} onClick={() => { setGuard(true); cmd({ kind: 'dummies', mode: 'block' }); }}>Guard<small>G</small></button></div>
          <div className="dp-sec">Weapon</div>
          <div className="dp-weapons">
            {(['fists', ...WEAPON_LIST] as WeaponId[]).map((w) => (
              <button key={w} className={me?.w === w ? 'active' : ''} title={WEAPONS[w].name} onClick={() => cmd({ kind: 'equip', w })}><WeaponIcon w={w} /></button>
            ))}
          </div>
          <div className="dp-row"><span>{me ? WEAPONS[me.w].name : ''}</span><em>{me ? WEAPONS[me.w].smash.name : ''}</em></div>
          <div className="dp-sec">Demos</div>
          <div className="dp-demos">
            {(['chain', 'rush', 'smash', 'skybreaker', 'phantom', 'harvest'] as const).map((d) => <button key={d} onClick={() => cmd({ kind: 'master', mode: 'demo', demo: d })}>{({ chain: 'Chain', rush: 'Rush', smash: 'Smash', skybreaker: 'Sky Breaker', phantom: 'Phantom', harvest: 'Harvest' })[d]}</button>)}
          </div>
          <button className="btn small" onClick={() => cmd({ kind: 'reset' })}>Reset positions <small>`</small></button>
          <p className="muted">Press Esc to free the mouse and use this panel. Shortcuts work while playing.</p>
        </div>
      )}
    </div>
  );
}

export { fxState };
