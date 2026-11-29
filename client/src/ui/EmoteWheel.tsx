// Emote wheel: hold T, flick the mouse toward an emote, release. Number keys pick directly while open.
import { useEffect, useMemo, useRef, useState } from 'react';
import { COS_RARITY_COLOR, EMOTE_LIST, type EmoteId } from '../../../shared/cosmetics';
import type { Profile } from '../../../shared/types';
import { socket } from '../net';
import { cam } from '../game/input';

export function EmoteWheel({ profile }: { profile: Profile | null }) {
  const owned = useMemo(() => EMOTE_LIST.filter((e) => profile?.creator || profile?.unlocked.includes(`emote_${e.id}`)), [profile]);
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(-1);
  const st = useRef({ x: 0, y: 0, hover: -1, open: false });

  useEffect(() => {
    const play = (id: EmoteId) => socket.emit('emote', id);
    const close = (fire: boolean) => {
      const s = st.current;
      if (fire && s.hover >= 0 && owned[s.hover]) play(owned[s.hover].id);
      s.open = false; s.hover = -1; cam.frozen = false;
      setOpen(false); setHover(-1);
    };
    const kd = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const s = st.current;
      if (e.code === 'KeyT' && !e.repeat && !s.open) {
        s.open = true; s.x = 0; s.y = 0; s.hover = -1; cam.frozen = true;
        setOpen(true); setHover(-1);
        return;
      }
      if (s.open && /^Digit[1-9]$/.test(e.code)) {
        const i = Number(e.code.slice(5)) - 1;
        e.stopImmediatePropagation(); e.preventDefault();
        if (owned[i]) { s.hover = i; close(true); }
      }
      if (s.open && e.code === 'Escape') close(false);
    };
    const ku = (e: KeyboardEvent) => { if (e.code === 'KeyT' && st.current.open) close(true); };
    const mm = (e: MouseEvent) => {
      const s = st.current;
      if (!s.open || !document.pointerLockElement) return;
      s.x = Math.max(-160, Math.min(160, s.x + e.movementX));
      s.y = Math.max(-160, Math.min(160, s.y + e.movementY));
      if (Math.hypot(s.x, s.y) < 28) { if (s.hover !== -1) { s.hover = -1; setHover(-1); } return; }
      const n = owned.length;
      const a = (Math.atan2(s.x, -s.y) + Math.PI * 2) % (Math.PI * 2);
      const i = Math.round(a / ((Math.PI * 2) / n)) % n;
      if (i !== s.hover) { s.hover = i; setHover(i); }
    };
    const toggle = () => { const s = st.current; if (s.open) close(false); else { s.open = true; s.hover = -1; cam.frozen = true; setOpen(true); setHover(-1); } };
    window.addEventListener('hha:emotewheel', toggle);
    window.addEventListener('keydown', kd, true);
    window.addEventListener('keyup', ku, true);
    window.addEventListener('mousemove', mm);
    return () => { window.removeEventListener('hha:emotewheel', toggle); window.removeEventListener('keydown', kd, true); window.removeEventListener('keyup', ku, true); window.removeEventListener('mousemove', mm); cam.frozen = false; };
  }, [owned]);

  if (!open) return null;
  const n = owned.length;
  return (
    <div className="emote-wheel">
      <div className="ew-ring">
        {owned.map((e, i) => {
          const a = (i / n) * Math.PI * 2;
          return (
            <button key={e.id} className={`ew-slot ${hover === i ? 'on' : ''}`} style={{ left: `calc(50% + ${Math.sin(a) * 150}px)`, top: `calc(50% - ${Math.cos(a) * 150}px)` }}
              onPointerDown={(ev) => { ev.preventDefault(); ev.stopPropagation(); socket.emit('emote', e.id); st.current.open = false; cam.frozen = false; setOpen(false); }}>
              <i style={{ background: COS_RARITY_COLOR[e.rarity] }} />
              <b>{e.name}</b>
              <kbd>{i + 1}</kbd>
            </button>
          );
        })}
        <div className="ew-center">{hover >= 0 ? <><b>{owned[hover].name}</b><span>release T</span></> : <><b>Emotes</b><span>flick to pick</span></>}</div>
      </div>
    </div>
  );
}
