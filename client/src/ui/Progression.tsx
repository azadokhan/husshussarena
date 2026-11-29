import { Podium } from './Podium';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { ContactShadows } from '@react-three/drei';
import * as THREE from 'three';
import { MASTERY_VARIANTS, WEAPONS, WEAPON_LIST, type WeaponId } from '../../../shared/constants';
import type { LeaderEntry, MatchResult, Profile } from '../../../shared/types';
import { ACHIEVEMENTS, MASTERY_XP, SEASON, SEASON_REWARDS, challengeDef, levelInfo, masteryLevel, masteryVariant, rankOf, seasonTier, titlesFor } from '../../../shared/progression';
import { createWeapon } from '../game/assets';
import { socket } from '../net';
import { WeaponIcon } from './icons';

const ROMAN = ['0', 'I', 'II', 'III', 'IV', 'V'];

export function RankBadge({ rp, small }: { rp: number; small?: boolean }) {
  const r = rankOf(rp);
  return (
    <div className={`rank-badge t${r.tier} ${small ? 'small' : ''}`} title={`${r.label} · ${rp} RP`}>
      <svg viewBox="0 0 40 44" width={small ? 26 : 52} height={small ? 28 : 56}>
        <path d="M20 2 L37 11 V28 C37 36 29 41 20 43 C11 41 3 36 3 28 V11 Z" className="shield" />
        <path d="M20 9 L31 15 V27 C31 32 26 35 20 37 C14 35 9 32 9 27 V15 Z" className="inner" />
        {Array.from({ length: Math.min(5, r.tier + 1) }, (_, i) => <circle key={i} cx={12 + i * 4} cy={23} r={1.6} className="pip" />)}
      </svg>
      {!small && <div><b>{r.label}</b><span>{rp} RP</span></div>}
    </div>
  );
}

// ---------------- Armory ----------------
function WeaponSpin({ w, variant }: { w: WeaponId; variant: number }) {
  const g = useRef<THREE.Group>(null!);
  // auto-fit: centre the model(s) and scale to a fixed display size
  const fitted = useMemo(() => {
    const [a, b] = createWeapon(w, 0, variant);
    const inner = new THREE.Group();
    if (a) { a.position.set(b ? -0.25 : 0, 0, 0); a.rotation.set(0, 0, b ? 0.25 : 0.35); inner.add(a); }
    if (b) { b.position.set(0.25, 0, 0); b.rotation.set(0, Math.PI, -0.25); inner.add(b); }
    const box3 = new THREE.Box3().setFromObject(inner);
    const size = box3.getSize(new THREE.Vector3()), c = box3.getCenter(new THREE.Vector3());
    const sc = 1.9 / Math.max(size.x, size.y, size.z, 0.01);
    inner.scale.setScalar(sc); inner.position.set(-c.x * sc, -c.y * sc, -c.z * sc);
    const outer = new THREE.Group(); outer.add(inner); return outer;
  }, [w, variant]);
  useFrame((_, dt) => { if (g.current) g.current.rotation.y += dt * 0.7; });
  return <group ref={g}><primitive object={fitted} /></group>;
}

export function Armory({ profile }: { profile: Profile }) {
  const [sel, setSel] = useState<WeaponId>('katana');
  const [variant, setVariant] = useState(0);
  const def = WEAPONS[sel];
  const mxp = profile.mastery?.[sel] ?? 0;
  const ml = masteryLevel(mxp);
  const unlockedVariant = masteryVariant(ml);
  useEffect(() => setVariant(Math.min(variant, unlockedVariant)), [sel]); // eslint-disable-line react-hooks/exhaustive-deps
  const next = MASTERY_XP[Math.min(5, ml + 1)];
  return (
    <div className="screen armory">
      <div className="arm-list">
        {(['fists', ...WEAPON_LIST] as WeaponId[]).map((w) => {
          const l = masteryLevel(profile.mastery?.[w] ?? 0);
          return (
            <button key={w} className={`arm-item ${sel === w ? 'active' : ''}`} onClick={() => setSel(w)}>
              <span className="ic"><WeaponIcon w={w} /></span>
              <span className="nm"><b>{WEAPONS[w].name}</b><em>{WEAPONS[w].cls}</em></span>
              <span className={`ml m${l}`}>{l ? ROMAN[l] : '—'}</span>
            </button>
          );
        })}
      </div>
      <div className="arm-stage">
        <Canvas camera={{ position: [0, 0.4, 3.4], fov: 36 }} dpr={[1, 2]} gl={{ toneMapping: THREE.NeutralToneMapping }}>
          <hemisphereLight args={['#FFFFFF', '#B9D9A6', 1.0]} />
          <directionalLight position={[3, 4, 4]} intensity={2.4} />
          <directionalLight position={[-3, 2, -2]} intensity={0.9} color="#E6F6DA" />
          <WeaponSpin key={`${sel}-${variant}`} w={sel} variant={variant} />
          <ContactShadows position={[0, -1.1, 0]} opacity={0.3} scale={4} blur={2.5} far={2} color="#202720" />
        </Canvas>
        <div className="arm-variants">
          {MASTERY_VARIANTS.map((v, i) => (
            <button key={v} disabled={i > unlockedVariant} className={variant === i ? 'active' : ''} onClick={() => setVariant(i)} title={i > unlockedVariant ? `Unlocks at mastery ${['', 'I', 'III', 'V'][i]}` : v}>
              {v}{i > unlockedVariant && <small>Mastery {['', 'I', 'III', 'V'][i]}</small>}
            </button>
          ))}
        </div>
      </div>
      <div className="arm-info">
        <div className="eyebrow">{def.cls} · {def.grip === 'none' ? 'Unarmed' : def.grip === 'dual' ? 'Dual-wield' : def.grip === '2h' ? 'Two-handed' : 'One-handed'}</div>
        <h2>{def.name}</h2>
        <p className="muted">{def.desc}</p>
        <div className="statbars">
          {(['speed', 'power', 'reach', 'control'] as const).map((k) => (
            <div key={k} className="sb"><span>{k}</span><div>{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= def.stats[k] ? 'on' : ''} />)}</div></div>
          ))}
        </div>
        <div className="pros"><div><b>Strong</b>{def.strengths}</div><div><b>Weak</b>{def.weakness}</div></div>
        <div className="smash-card">
          <span>Huss-Smash · hold RMB</span>
          <b>{def.smash.name}</b>
          <p>{def.smash.desc}</p>
        </div>
        <div className="combo-line"><span>Light chain</span>{def.light.map((a, i) => <i key={i} title={`${Math.round(a.damage)} dmg`}>{Math.round(a.damage)}</i>)}<span>Heavy</span><i className="hv">{def.heavy.damage}</i></div>
        <div className="mastery">
          <div className="m-head"><span>Mastery {ml ? ROMAN[ml] : '—'}</span><em>{ml >= 5 ? 'Maxed' : `${mxp} / ${next} XP`}</em></div>
          <div className="bar"><div style={{ width: `${ml >= 5 ? 100 : Math.min(100, ((mxp - MASTERY_XP[ml]) / (next - MASTERY_XP[ml])) * 100)}%` }} /></div>
          <p className="muted">Earn mastery with hits (+2) and eliminations (+40) using this weapon. Variants are cosmetic: Verdant at I, Radiant at III, Huss at V.</p>
        </div>
      </div>
    </div>
  );
}

// ---------------- Progress ----------------
export function ProgressScreen({ profile }: { profile: Profile }) {
  const lv = levelInfo(profile.xp);
  const rk = rankOf(profile.rp ?? 0);
  const tier = seasonTier(profile.seasonXp ?? 0);
  const titles = titlesFor(profile);
  const trackRef = useRef<HTMLDivElement>(null);
  useEffect(() => { trackRef.current?.querySelector('.tier.cur')?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, []);
  const tot = profile.totals ?? {};
  return (
    <div className="screen progress">
      <div className="pg-top">
        <div className="panel pg-card"><RankBadge rp={profile.rp ?? 0} /><div className="bar"><div style={{ width: `${rk.pct * 100}%` }} /></div><p className="muted">Ranked RP from placement and eliminations every match. Higher ranks cost more to enter.</p></div>
        <div className="panel pg-card"><div className="eyebrow">Level</div><div className="big-num">{lv.level}</div><div className="bar"><div style={{ width: `${(lv.into / lv.need) * 100}%` }} /></div><p className="muted">{lv.into} / {lv.need} XP to level {lv.level + 1}. Abilities unlock at levels 2, 3, 5 and 7.</p></div>
        <div className="panel pg-card"><div className="eyebrow">Title</div>
          <select value={profile.title ?? 'Rookie'} onChange={(e) => socket.emit('profile:update', { title: e.target.value })}>{titles.map((t) => <option key={t}>{t}</option>)}</select>
          <p className="muted">Earned from achievements, the season track and rank. Shown on your name tag.</p>
        </div>
      </div>
      <div className="panel">
        <div className="pg-head"><div className="eyebrow">{SEASON.name}</div><span className="muted">Tier {tier} / {SEASON.tiers} · {(profile.seasonXp ?? 0) % SEASON.xpPerTier} / {SEASON.xpPerTier} XP</span></div>
        <div className="track scroll" ref={trackRef}>
          {Array.from({ length: SEASON.tiers }, (_, i) => i + 1).map((t) => {
            const r = SEASON_REWARDS[t];
            return (
              <div key={t} className={`tier ${t <= tier ? 'got' : ''} ${t === tier + 1 ? 'cur' : ''} ${r.kind !== 'coins' ? 'special' : ''}`}>
                <b>{t}</b><span>{r.kind === 'coins' ? `◆ ${r.value}` : r.kind === 'title' ? `Title: ${r.value}` : 'Cosmetic'}</span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="pg-grid">
        <div className="panel">
          <div className="eyebrow">Daily challenges · reset at 00:00 UTC</div>
          {profile.daily?.items.map((c) => <Challenge key={c.id} id={c.id} progress={c.progress} done={c.done} />)}
          <div className="eyebrow" style={{ marginTop: 14 }}>Weekly challenges</div>
          {profile.weekly?.items.map((c) => <Challenge key={c.id} id={c.id} progress={c.progress} done={c.done} />)}
        </div>
        <div className="panel">
          <div className="eyebrow">Achievements · {profile.achievements?.length ?? 0} / {ACHIEVEMENTS.length}</div>
          <div className="ach-grid">
            {ACHIEVEMENTS.map((a) => {
              const got = profile.achievements?.includes(a.id);
              return <div key={a.id} className={`ach ${got ? 'got' : ''}`}><b>{a.name}</b><span>{a.desc}</span><em>Title: {a.title}</em></div>;
            })}
          </div>
        </div>
        <div className="panel">
          <div className="eyebrow">Career</div>
          <div className="career">
            {[['Matches', profile.matches], ['Wins', profile.wins], ['Eliminations', profile.kills], ['Finishers', tot.finishers ?? 0], ['Parries', tot.parries ?? 0], ['Perfect dodges', tot.perfects ?? 0], ['Smash hits', tot.smashHits ?? 0], ['Best combo', profile.bestCombo ?? 0], ['Damage dealt', tot.dmg ?? 0]].map(([k, v]) => <div key={k as string}><span>{k}</span><b>{(v as number).toLocaleString()}</b></div>)}
          </div>
        </div>
      </div>
    </div>
  );
}

function Challenge({ id, progress, done }: { id: string; progress: number; done: boolean }) {
  const d = challengeDef(id);
  if (!d) return null;
  return (
    <div className={`chal ${done ? 'done' : ''}`}>
      <div><b>{d.text}</b><span>+{d.xp} XP</span></div>
      <div className="bar"><div style={{ width: `${Math.min(100, (progress / d.goal) * 100)}%` }} /></div>
      <em>{done ? 'Complete' : `${progress.toLocaleString()} / ${d.goal.toLocaleString()}`}</em>
    </div>
  );
}

// ---------------- Leaderboard ----------------
export function Leaderboard() {
  const [data, setData] = useState<{ online: boolean; entries: LeaderEntry[] } | null>(null);
  useEffect(() => { socket.emit('leaderboard', (d: { online: boolean; entries: LeaderEntry[] }) => setData(d)); }, []);
  return (
    <div className="screen leaderboard">
      <div className="panel">
        <div className="pg-head"><div className="eyebrow">Ranked leaderboard · {SEASON.name}</div>{data && !data.online && <span className="muted">This standalone build runs offline, so only your own record is shown. The online server ranks every player.</span>}</div>
        <div className="lb-row head"><span>#</span><span>Fighter</span><span>Rank</span><span>RP</span><span>Level</span><span>Wins</span></div>
        {!data && <p className="muted">Loading…</p>}
        {data?.entries.map((e, i) => (
          <div key={i} className={`lb-row ${e.you ? 'me' : ''}`}>
            <span>{i + 1}</span><span><b>{e.name}</b>{e.title && <em>{e.title}</em>}</span><span className="rk"><RankBadge rp={e.rp} small />{rankOf(e.rp).label}</span><span>{e.rp}</span><span>{e.level}</span><span>{e.wins}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------- Results ----------------
export function ResultsCard({ result, modeName, onBack }: { result: MatchResult; modeName: string; onBack: () => void }) {
  const p = result.progress;
  const s = result.stats;
  const rkB = p ? rankOf(p.rpBefore) : null, rkA = p ? rankOf(p.rpAfter) : null;
  return (
    <div className="results">
      <div className="card wide">
        <div className="res-left">
          <div className="eyebrow">{modeName} · results</div>
          <h1 className={result.placement === 1 ? 'win' : ''}>{result.placement === 1 ? 'VICTORY' : `#${result.placement}`}</h1>
          <p>{result.placement === 1 ? 'Last fighter standing.' : <>Winner · <b>{result.winnerName}</b></>}</p>
          {result.podium && result.podium.length > 0 && <Podium entries={result.podium} />}
          <div className="res-stats">
            {[['Elims', s.kills], ['Damage', s.dmg], ['Best combo', s.maxCombo], ['Finishers', s.finishers], ['Parries', s.parries], ['Perfect dodges', s.perfects], ['Smash hits', s.smashHits], ['Rush hits', s.rushHits]].map(([k, v]) => <div key={k as string}><b>{v as number}</b><span>{k}</span></div>)}
          </div>
          <button className="btn" onClick={onBack}>Back to lobby</button>
        </div>
        {p && (
          <div className="res-right">
            <div className="xp-total"><b>+{p.xp}</b><span>XP</span><b>+{p.coins}</b><span>coins</span></div>
            <div className="xp-lines">{p.breakdown.map(([k, v], i) => <div key={i} style={{ animationDelay: `${i * 0.06}s` }}><span>{k}</span><b>+{v}</b></div>)}</div>
            <div className="res-chips">
              {p.levelAfter > p.levelBefore && <div className="chip up">Level up · {p.levelAfter}</div>}
              {rkB && rkA && <div className={`chip ${p.rpAfter >= p.rpBefore ? 'up' : 'down'}`}>{rkA.label} · {p.rpAfter - p.rpBefore >= 0 ? '+' : ''}{p.rpAfter - p.rpBefore} RP</div>}
              {p.seasonTierAfter > p.seasonTierBefore && <div className="chip up">Season tier {p.seasonTierAfter}</div>}
              {p.challenges.map((c) => <div key={c} className="chip up">Challenge · {c}</div>)}
              {p.achievements.map((a) => <div key={a} className="chip gold">Achievement · {ACHIEVEMENTS.find((x) => x.id === a)?.name}</div>)}
              {p.mastery.filter((m) => m.after > m.before).map((m) => <div key={m.w} className="chip up">{WEAPONS[m.w].name} mastery {ROMAN[m.after]}</div>)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
