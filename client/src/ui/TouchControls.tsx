// Phone / tablet controls: floating joystick on the left, drag-to-look on the right, action buttons bottom-right.
import { useEffect, useRef, useState } from 'react';
import { touch, touchEdge, touchLook } from '../game/input';

export const isTouchDevice = () => typeof window !== 'undefined' && (new URLSearchParams(location.search).has('touch') || window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window);

type Edge = Parameters<typeof touchEdge>[0];

function Btn({ label, cls, edge, hold, onDown, onUp }: { label: string; cls: string; edge?: Edge; hold?: 'block' | 'jh' | 'hh' | 'sprint'; onDown?: () => void; onUp?: () => void }) {
  const [on, setOn] = useState(false);
  return (
    <button
      className={`tc-btn ${cls} ${on ? 'on' : ''}`}
      onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); (e.target as HTMLElement).setPointerCapture?.(e.pointerId); setOn(true); if (hold) touch[hold] = true; if (edge) touchEdge(edge); onDown?.(); }}
      onPointerUp={(e) => { e.stopPropagation(); setOn(false); if (hold) touch[hold] = false; onUp?.(); }}
      onPointerCancel={() => { setOn(false); if (hold) touch[hold] = false; }}
    >{label}</button>
  );
}

export function TouchControls() {
  const stick = useRef<{ id: number; ox: number; oy: number } | null>(null);
  const look = useRef<{ id: number; x: number; y: number } | null>(null);
  const [knob, setKnob] = useState<{ ox: number; oy: number; dx: number; dy: number } | null>(null);

  useEffect(() => {
    document.body.classList.add('touch-mode');
    return () => { document.body.classList.remove('touch-mode'); touch.mx = 0; touch.mz = 0; touch.sprint = false; };
  }, []);

  const onDown = (e: React.PointerEvent) => {
    const left = e.clientX < window.innerWidth * 0.42;
    if (left && !stick.current) { stick.current = { id: e.pointerId, ox: e.clientX, oy: e.clientY }; setKnob({ ox: e.clientX, oy: e.clientY, dx: 0, dy: 0 }); }
    else if (!left && !look.current) look.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const s = stick.current, l = look.current;
    if (s && e.pointerId === s.id) {
      let dx = e.clientX - s.ox, dy = e.clientY - s.oy;
      const R = 60, m = Math.hypot(dx, dy);
      if (m > R) { dx = (dx / m) * R; dy = (dy / m) * R; }
      touch.mx = dx / R; touch.mz = -dy / R;
      touch.sprint = m > R * 0.95;
      setKnob({ ox: s.ox, oy: s.oy, dx, dy });
    } else if (l && e.pointerId === l.id) {
      touchLook(e.clientX - l.x, e.clientY - l.y);
      l.x = e.clientX; l.y = e.clientY;
    }
  };
  const onUp = (e: React.PointerEvent) => {
    if (stick.current?.id === e.pointerId) { stick.current = null; touch.mx = 0; touch.mz = 0; touch.sprint = false; setKnob(null); }
    if (look.current?.id === e.pointerId) look.current = null;
  };

  return (
    <div className="touch-layer" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      {knob ? (
        <div className="tc-stick" style={{ left: knob.ox - 70, top: knob.oy - 70 }}><i style={{ transform: `translate(${knob.dx}px, ${knob.dy}px)` }} /></div>
      ) : (
        <div className="tc-stick idle"><i /></div>
      )}
      <div className="tc-cluster">
        <Btn label="Attack" cls="big" edge="light" />
        <Btn label="Heavy" cls="heavy" edge="heavy" hold="hh" />
        <Btn label="Jump" cls="jump" edge="jump" hold="jh" />
        <Btn label="Dash" cls="dash" edge="dash" />
        <Btn label="Block" cls="block" hold="block" />
      </div>
      <div className="tc-small">
        <Btn label="Q" cls="sm" edge="ab1" />
        <Btn label="E" cls="sm" edge="ab2" />
        <Btn label="Grab" cls="sm" edge="interact" />
        <Btn label="Slide" cls="sm" edge="slide" />
        <Btn label="Emote" cls="sm" onDown={() => window.dispatchEvent(new Event('hha:emotewheel'))} />
      </div>
    </div>
  );
}
