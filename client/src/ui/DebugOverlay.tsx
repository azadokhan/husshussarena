// F3 (or ?debug=1): frame rate, network timing and server tick rate, for tracking down stutters.
import { useEffect, useRef, useState } from 'react';
import { isOffline, netDiag } from '../net';
import { playback } from '../game/interp';

export function DebugOverlay() {
  const [on, setOn] = useState(() => new URLSearchParams(location.search).has('debug'));
  const [txt, setTxt] = useState<string[]>([]);
  const frames = useRef<number[]>([]);
  useEffect(() => {
    const kd = (e: KeyboardEvent) => { if (e.code === 'F3') { e.preventDefault(); setOn((v) => !v); } };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, []);
  useEffect(() => {
    if (!on) return;
    let raf = 0, last = performance.now();
    const loop = (t: number) => { frames.current.push(t - last); last = t; if (frames.current.length > 240) frames.current.shift(); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    const iv = setInterval(() => {
      const f = frames.current.slice(-120);
      const avg = f.length ? f.reduce((a, b) => a + b, 0) / f.length : 0;
      const g = netDiag.gaps.slice(-60);
      const gavg = g.length ? g.reduce((a, b) => a + b, 0) / g.length : 0;
      const stale = netDiag.lastAt ? performance.now() - netDiag.lastAt : 0;
      setTxt([
        `${isOffline() ? 'OFFLINE (bots in this browser)' : 'ONLINE'}`,
        `fps ${avg ? Math.round(1000 / avg) : '-'} · worst frame ${Math.round(Math.max(0, ...f))} ms`,
        `updates ${gavg ? Math.round(1000 / gavg) : '-'}/s · worst gap ${Math.round(Math.max(0, ...g))} ms${stale > 250 ? ` · STALLED ${Math.round(stale)} ms` : ''}`,
        `ping ${Math.round(netDiag.rtt)} ms · buffer ${Math.round(playback.delay * 1000)} ms`,
        `server ${netDiag.tps || '-'} ticks/s (target 60)`,
      ]);
    }, 250);
    return () => { cancelAnimationFrame(raf); clearInterval(iv); };
  }, [on]);
  if (!on) return null;
  return <div className="debug-overlay">{txt.map((l, i) => <div key={i}>{l}</div>)}<small>F3 to hide</small></div>;
}
