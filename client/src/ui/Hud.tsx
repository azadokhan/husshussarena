import { TEAM_GOAL, TEAM_NAMES } from '../../../shared/constants';
import { useEffect, useRef, useState } from 'react';
import { ABILITIES, MASTERY_VARIANTS, MODES, RARITIES, WEAPONS } from '../../../shared/constants';
import type { FxEvent, Snapshot } from '../../../shared/types';
import { latest, meta } from '../net';
import { hudBus } from './hudBus';
import { cam } from '../game/input';
import { AbilityIcon, GearIcon, SkullIcon, WeaponIcon } from './icons';
import { SettingsPanel } from './Settings';
import { MAPS } from '../../../shared/maps';
import { sfx } from '../game/audio';
import { view } from '../game/interp';

const EVENT_DESC: Record<string, string> = {
  supply: 'A crate is dropping inside the zone — Epic or Legendary weapon inside.',
  frenzy: 'Abilities recharge twice as fast.',
  lowgrav: 'Gravity halved. Air combos everywhere.',
  springs: 'Healing springs have appeared. Stand in them to recover.',
  laststand: 'Damage +25%. No more regeneration. Finish it.',
  stage: '',
};

export function Hud({ onLeave }: { onLeave: () => void }) {
  const [s, setS] = useState<Snapshot | null>(null);
  const [feed, setFeed] = useState<{ id: number; msg: string; mine: boolean }[]>([]);
  const [toast, setToast] = useState('');
  const [board, setBoard] = useState(false);
  const [locked, setLocked] = useState(false);
  const [banner, setBanner] = useState<{ id: number; victim: boolean; name: string } | null>(null);
  const [fight, setFight] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [lagHp, setLagHp] = useState(100);
  const phaseRef = useRef('');
  const [marker, setMarker] = useState<{ id: number; heavy: boolean; kill: boolean } | null>(null);
  const [combo, setCombo] = useState({ n: 0, id: 0 });
  const comboT = useRef(0);
  const [hurts, setHurts] = useState<{ id: number; ang: number | null; dmg: number }[]>([]);
  const [flash, setFlash] = useState(0);
  const timerRef = useRef(-1);
  const lowHpT = useRef(0);
  const [callouts, setCallouts] = useState<{ id: number; text: string; sub?: string; big?: boolean; bad?: boolean }[]>([]);
  const [evBanner, setEvBanner] = useState<{ id: number; k: string; msg: string } | null>(null);

  useEffect(() => {
    const t = setInterval(() => {
      const sn = latest();
      setS(sn);
      if (sn && phaseRef.current === 'countdown' && sn.phase === 'live') { setFight(true); sfx.beep(true); setTimeout(() => setFight(false), 1100); }
      if (sn && sn.phase === 'countdown' && sn.timer !== timerRef.current) { timerRef.current = sn.timer; if (sn.timer <= 3 && sn.timer > 0) sfx.beep(false); }
      const meNow = sn?.players.find((p) => p.id === meta.you);
      if (meNow && meNow.hp > 0 && meNow.hp < 30 && sn?.zone !== null && performance.now() - lowHpT.current > 1100) { lowHpT.current = performance.now(); sfx.lowHp(); }
      if (performance.now() - comboT.current > 1600) setCombo((c) => (c.n ? { n: 0, id: c.id } : c));
      if (sn) phaseRef.current = sn.phase;
    }, 80);
    let n = 0;
    const offs = [
      hudBus.on('feed', (e: FxEvent) => { const id = ++n; setFeed((f) => [...f.slice(-4), { id, msg: e.msg ?? '', mine: e.a === meta.you || e.v === meta.you }]); setTimeout(() => setFeed((f) => f.filter((x) => x.id !== id)), 5000); }),
      hudBus.on('toast', (m: string) => { setToast(m); setTimeout(() => setToast(''), 1800); }),
      hudBus.on('hitmarker', (m: { heavy: boolean; kill: boolean }) => {
        const id = ++n; setMarker({ id, ...m });
        if (!m.kill) {
          sfx.hitmarker(false);
          const fresh = performance.now() - comboT.current > 1600;
          comboT.current = performance.now();
          setCombo((c) => { const nn = fresh ? 1 : c.n + 1; if (nn >= 2) sfx.combo(nn); return { n: nn, id }; });
        } else { setFlash(id); setTimeout(() => setFlash((f) => (f === id ? 0 : f)), 140); }
        setTimeout(() => setMarker((x) => (x?.id === id ? null : x)), m.kill ? 420 : 180);
      }),
      hudBus.on('callout', (c: { text: string; sub?: string; big?: boolean; bad?: boolean }) => { const id = ++n; setCallouts((f) => [...f.slice(-2), { id, ...c }]); setTimeout(() => setCallouts((f) => f.filter((x) => x.id !== id)), c.big ? 1300 : 950); }),
      hudBus.on('event', (e: { k: string; msg: string }) => { const id = ++n; setEvBanner({ id, ...e }); setTimeout(() => setEvBanner((x) => (x?.id === id ? null : x)), 3200); }),
      hudBus.on('hurt', (h: { dmg: number; ang: number | null }) => { const id = ++n; setHurts((f) => [...f.slice(-3), { id, ...h }]); setTimeout(() => setHurts((f) => f.filter((x) => x.id !== id)), 900); }),
      hudBus.on('elimBanner', (b: { victim: boolean; name: string }) => { const id = ++n; setBanner({ id, ...b }); setTimeout(() => setBanner((x) => (x?.id === id ? null : x)), b.victim ? 3200 : 1800); }),
    ];
    const kd = (e: KeyboardEvent) => { if (e.code === 'Tab') { e.preventDefault(); setBoard(true); } };
    const ku = (e: KeyboardEvent) => { if (e.code === 'Tab') setBoard(false); };
    const pl = () => setLocked(!!document.pointerLockElement);
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku); document.addEventListener('pointerlockchange', pl);
    return () => { clearInterval(t); offs.forEach((o) => o()); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); document.removeEventListener('pointerlockchange', pl); };
  }, []);

  const me = s?.players.find((p) => p.id === meta.you);
  // trailing "damage taken" bar
  useEffect(() => {
    if (!me) return;
    if (me.hp > lagHp) setLagHp(me.hp);
    else if (me.hp < lagHp) { const t = setTimeout(() => setLagHp(me.hp), 450); return () => clearTimeout(t); }
  }, [me?.hp]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s) return <div className="hud"><div className="center-msg">Connecting to match…</div></div>;
  const mm = Math.floor(s.timer / 60), ss = String(s.timer % 60).padStart(2, '0');
  const outside = me && s.zone && Math.hypot(me.x - s.zone.x, me.z - s.zone.z) > s.zone.r;
  const zoneDir = me && s.zone ? Math.atan2(s.zone.x - me.x, s.zone.z - me.z) : 0;
  const modeName = s.zone ? MODES.royale.name : MODES.knockout.name;
  const mapName = s.zone ? MAPS.valley.name : MAPS.sky.name;
  const dead = me?.st === 'dead';

  return (
    <div className={`hud ${s.stage === 'Dojo' ? 'in-dojo' : ''}`}>
      {s.teams && (() => {
        const mine = me?.tm ?? 0;
        return (
          <div className="team-score">
            <div className={`ts t0 ${mine === 0 ? 'mine' : ''}`}><span>{TEAM_NAMES[0]}{mine === 0 ? ' · you' : ''}</span><b>{s.teams[0]}</b></div>
            <div className="ts-goal">first to {TEAM_GOAL}</div>
            <div className={`ts t1 ${mine === 1 ? 'mine' : ''}`}><b>{s.teams[1]}</b><span>{TEAM_NAMES[1]}{mine === 1 ? ' · you' : ''}</span></div>
          </div>
        );
      })()}
      <div className="hud-top">
        {!s.teams && <div className="stat"><b>{s.alive}</b><span>alive</span></div>}
        <div className="stat time"><b>{s.phase === 'countdown' ? '--:--' : `${mm}:${ss}`}</b><span>{s.phase === 'ended' ? 'match over' : 'time'}</span></div>
        <div className="stat"><b>{me?.k ?? 0}</b><span>elims</span></div>
        {s.zone && <div className="stat wide"><b>{s.zone.shrinkIn > 0 ? `${s.zone.shrinkIn}s` : 'Closing'}</b><span>{s.zone.shrinkIn > 0 ? 'zone shrinks' : 'storm moving'}</span></div>}
      </div>
      {s.phase === 'live' && (
        <div className="stage-row">
          <div className={`stage-chip ${s.stage === 'Last Stand' || s.stage === 'Final Duel' ? 'hot' : ''}`}>{s.stage}</div>
          {s.events.filter((e) => e.id !== 'laststand').map((e) => <div key={e.id} className="event-chip">{e.name}<b>{e.left}s</b></div>)}
        </div>
      )}
      {(s.stage === 'Last Stand' || s.stage === 'Final Duel') && s.phase === 'live' && <div className="laststand-frame" />}
      {evBanner && (
        <div className="event-banner" key={evBanner.id}>
          <span>{evBanner.k === 'stage' || evBanner.k === 'laststand' ? 'New phase' : 'Round event'}</span>
          <b>{evBanner.msg}</b>
          <em>{EVENT_DESC[evBanner.k] ?? ''}</em>
        </div>
      )}
      <div className="callouts">{callouts.map((c) => <div key={c.id} className={`callout ${c.big ? 'big' : ''} ${c.bad ? 'bad' : ''}`}><b>{c.text}</b>{c.sub && <span>{c.sub}</span>}</div>)}</div>
      <button className="hud-gear" onClick={() => { document.exitPointerLock?.(); setShowSettings(true); }} aria-label="Settings"><GearIcon /></button>

      <div className="feed">{feed.map((f) => <div key={f.id} className={`feed-item ${f.mine ? 'mine' : ''}`}><SkullIcon />{f.msg}</div>)}</div>
      <SpeedLines />
      {hurts.length > 0 && <div className="hurt-vignette" key={hurts[hurts.length - 1].id} style={{ opacity: Math.min(1, 0.35 + hurts[hurts.length - 1].dmg / 30) }} />}
      {me && me.hp < 30 && me.st !== 'dead' && s.zone !== null && <div className="lowhp-vignette" />}
      {flash > 0 && <div className="kill-flash" key={flash} />}
      <div className="hurt-dirs">{hurts.filter((h) => h.ang !== null).map((h) => <div key={h.id} className="hurt-arc" style={{ transform: `rotate(${cam.yaw + Math.PI - (h.ang as number)}rad)` }}><i /></div>)}</div>
      {combo.n >= 2 && (
        <div className="combo" key={combo.id}><b>{combo.n}</b><span>hit combo</span></div>
      )}

      {s.phase === 'countdown' && (
        <div className="intro">
          <div className="intro-mode">{modeName}</div>
          <div className="intro-map">{mapName}</div>
          <div className="intro-count" key={s.timer}>{s.timer}</div>
        </div>
      )}
      {fight && <div className="fight">FIGHT</div>}
      {banner && (
        <div className={`elim-banner ${banner.victim ? 'victim' : ''}`} key={banner.id}>
          <span>{banner.victim ? 'Eliminated by' : 'Eliminated'}</span><b>{banner.name || 'the arena'}</b>
          {banner.victim && me && <em>Placed #{me.st === 'dead' ? s.players.filter((p) => p.st !== 'dead').length + 1 : '-'}</em>}
        </div>
      )}
      {outside && s.phase === 'live' && (
        <div className="zone-warn"><span style={{ display: 'inline-block', transform: `rotate(${cam.yaw + Math.PI - zoneDir}rad)` }}>↑</span> Outside the zone — move to safety</div>
      )}
      {toast && <div className="toast">{toast}</div>}
      {!locked && s.phase === 'live' && !dead && !showSettings && <div className="click-hint">Click to lock the mouse · Esc to release</div>}
      {dead && s.phase !== 'ended' && (me?.rs ?? 0) > 0 && (
        <div className="second-wind"><span>Second Wind</span><b>{me!.rs}</b><em>Dropping back in…</em></div>
      )}
      {dead && s.phase !== 'ended' && !(me?.rs) && (
        <div className="spectate"><span>Spectating</span><button className="btn ghost small" onClick={onLeave}>Return to menu</button></div>
      )}

      {me && !dead && (
        <div className="hud-bottom">
          <div className="hp">
            <div className="hp-label"><span>{s.zone === null && s.stage !== 'Dojo' && !s.teams ? 'Knockback shield' : 'Health'}{(me.lv ?? 0) > 0 && s.stage === 'Gear Up' ? ' · Second Wind ready' : ''}</span><b>{me.hp}</b></div>
            <div className="hp-bar">
              <div className="lag" style={{ width: `${lagHp}%` }} />
              <div className={`fill ${me.hp < 30 ? 'low' : ''}`} style={{ width: `${me.hp}%` }} />
              <i style={{ left: '25%' }} /><i style={{ left: '50%' }} /><i style={{ left: '75%' }} />
            </div>
          </div>
          <div className={`weapon-card r${me.r ?? 0}`}>
            <div className="wi"><WeaponIcon w={me.w} /></div>
            <div><span>{me.w === 'fists' ? 'Unarmed' : RARITIES[me.r ?? 0].name}{me.mv ? ` · ${MASTERY_VARIANTS[me.mv]}` : ''}</span><b>{WEAPONS[me.w].name}</b><i>Hold RMB · {WEAPONS[me.w].smash.name}</i></div>
            <kbd>F</kbd>
          </div>
          {[0, 1].map((i) => {
            const cd = i === 0 ? me.cd1 : me.cd2, ab = ABILITIES[me.ab[i]];
            const frac = cd / ab.cooldown;
            return (
              <div key={i} className={`ability ${cd > 0 ? 'cooling' : 'ready'}`} title={ab.desc}>
                <svg className="ring" viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" /><circle className="prog" cx="24" cy="24" r="21" style={{ strokeDashoffset: `${132 * frac}` }} /></svg>
                <div className="ai"><AbilityIcon a={me.ab[i]} /></div>
                {cd > 0 && <em>{Math.ceil(cd)}</em>}
                <kbd>{i === 0 ? 'Q' : 'E'}</kbd>
                <span className="an">{ab.name}</span>
              </div>
            );
          })}
        </div>
      )}
      {!dead && s.phase === 'live' && <div className="crosshair"><i /><i /><i /><i /></div>}
      {me && me.st === 'charge' && (
        <svg className={`charge-ring ${(me.ch ?? 0) >= 1 ? 'full' : ''}`} viewBox="0 0 80 80"><circle cx="40" cy="40" r="34" /><circle className="p" cx="40" cy="40" r="34" style={{ strokeDashoffset: 214 * (1 - Math.min(1, (me.ch ?? 0))) }} /></svg>
      )}
      {me && (me.ct ?? 0) > 0 && !dead && <div className="counter-tag">Counter ready</div>}
      {marker && <div className={`hitmarker ${marker.heavy ? 'heavy' : ''} ${marker.kill ? 'kill' : ''}`} key={marker.id}><i /><i /><i /><i /></div>}

      {board && (
        <div className="scoreboard">
          <div className="sb-head"><h3>Scoreboard</h3><span>{s.alive} of {s.players.length} remaining</span></div>
          <div className="row head"><span>Fighter</span><span>Weapon</span><span>Elims</span></div>
          {[...s.players].sort((a, b) => b.k - a.k || b.hp - a.hp).map((p) => (
            <div key={p.id} className={`row ${p.id === meta.you ? 'me' : ''} ${p.st === 'dead' ? 'dead' : ''}`}>
              <span>{p.n} {p.bot && <i className="bot-badge">BOT</i>}</span><span className="wcell"><WeaponIcon w={p.w} />{WEAPONS[p.w].name}</span><b>{p.k}</b>
            </div>
          ))}
        </div>
      )}
      {showSettings && <SettingsPanel onClose={() => setShowSettings(false)} />}
      <div className="controls-hint">WASD move · Shift sprint/dash · Space jump · Ctrl slide · LMB light (sprinting = rush) · RMB heavy · hold RMB Huss-Smash · R block (just before a hit = parry) · Q/E abilities · F pick up · hold T emotes · Tab scores</div>
    </div>
  );
}

/** Radial speed lines when moving very fast (dash, slide-jump, knockback) — the "motion blur" read. */
function SpeedLines() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0, level = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const cv = ref.current;
      if (!cv) return;
      const me = view.get(meta.you);
      const sp = me && me.st !== 'dead' ? Math.hypot(me.vx ?? 0, me.vz ?? 0) : 0;
      const target = Math.max(0, Math.min(1, (sp - 10.5) / 9));
      level += (target - level) * 0.2;
      const w = cv.clientWidth, h = cv.clientHeight;
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      const c = cv.getContext('2d')!;
      c.clearRect(0, 0, w, h);
      if (level < 0.02) return;
      const cx = w / 2, cy = h / 2, R = Math.hypot(cx, cy);
      c.strokeStyle = `rgba(255,255,255,${0.55 * level})`;
      for (let i = 0; i < 46; i++) {
        const a = Math.random() * Math.PI * 2, r0 = R * (0.55 + Math.random() * 0.25), r1 = r0 + R * (0.12 + Math.random() * 0.3) * level;
        c.lineWidth = 1 + Math.random() * 2.5;
        c.beginPath(); c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); c.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); c.stroke();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="speedlines" />;
}
