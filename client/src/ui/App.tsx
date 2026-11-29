import { useEffect, useMemo, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { OrbitControls, ContactShadows } from '@react-three/drei';
import { ABILITIES, MODES, type AbilityId, type ModeId } from '../../../shared/constants';
import type { Cosmetics, LobbyState, MatchResult, MatchStart, PartyState, Profile } from '../../../shared/types';
import { isOffline, clearSnaps, meta, socket } from '../net';
import { Game } from '../game/Game';
import { Character } from '../game/Character';
import type { RenderPlayer } from '../game/interp';
import { Hud } from './Hud';
import { DojoOverlay } from './Dojo';
import { EmoteWheel } from './EmoteWheel';
import { DebugOverlay } from './DebugOverlay';
import { TouchControls, isTouchDevice } from './TouchControls';
import { LESSONS } from '../../../shared/dojo';
import { CHARACTER_NAMES, loadAssets, onProgress } from '../game/assets';
import { initAudio, sfx, whenAudioUnlocked } from '../game/audio';
import { music } from '../game/music';
import { snapSubs } from '../net';
import type { Snapshot } from '../../../shared/types';
import { SettingsPanel } from './Settings';
import { Armory, Leaderboard, ProgressScreen, RankBadge, ResultsCard } from './Progression';
import { levelInfo } from '../../../shared/progression';
import { GearIcon } from './icons';

type Screen = 'menu' | 'locker' | 'armory' | 'progress' | 'ranks' | 'shop' | 'game';
const TAB_NAMES: Partial<Record<Screen, string>> = { menu: 'Play', locker: 'Locker', armory: 'Armory', progress: 'Progress', ranks: 'Leaderboard', shop: 'Shop' };
import type { ShopItem } from '../../../shared/shop';
import { COS_RARITY_COLOR, EMOTES, type CosRarity, type EmoteId } from '../../../shared/cosmetics';

// menu preview emote (the Locker's "Try" buttons)
const previewEmote = { id: '' as string, at: 0 };
const SKIN_SWATCH: Record<string, string> = {
  marble: 'linear-gradient(135deg,#F3F6F2 0%,#DADDD8 38%,#202720 40%,#F3F6F2 44%,#E7E9E5 70%,#9AA09A 72%,#F3F6F2 75%)',
  neon: 'linear-gradient(135deg,#0d120d 0%,#202720 44%,#A8E66A 48%,#202720 52%,#0d120d 80%,#A8E66A 83%,#0d120d 86%)',
  frost: 'linear-gradient(135deg,#B6E2EE,#F5FDFF 50%,#CDEFF7 70%,#FFFFFF 72%,#BFE6F0)',
  toxic: 'radial-gradient(circle at 30% 30%,#D6FF8A,#6CB82C 40%,#2E5A10 80%)',
  holo: 'repeating-linear-gradient(0deg,rgba(255,255,255,.0) 0 3px,rgba(255,255,255,.55) 3px 5px),linear-gradient(135deg,#BDF3C9,#FFFFFF 50%,#9FE0CF)',
  void: 'radial-gradient(circle at 25% 30%,#fff 0 1px,transparent 2px),radial-gradient(circle at 70% 60%,#fff 0 1px,transparent 2px),radial-gradient(circle at 50% 20%,#A8E66A 0 1px,transparent 2px),radial-gradient(circle at 70% 30%,#24361f,#050806 65%)',
  prism: 'linear-gradient(135deg,#FF8FA3,#FFD36E,#9BF0A0,#8FD3FF,#C59BEB)',
  creator: 'linear-gradient(135deg,#FFF8E6,#FFD36E 40%,#FFFFFF 55%,#A8E66A)',
};

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [connected, setConnected] = useState(socket.connected);
  const [online, setOnline] = useState<{ online: number; matches: number } | null>(null);
  const [, setNet] = useState(0);
  const [screen, setScreen] = useState<Screen>('menu');
  const [mode, setMode] = useState<ModeId>('royale');
  const [difficulty, setDifficulty] = useState<'easy' | 'normal' | 'hard'>('normal');
  const [abilities, setAbilities] = useState<[AbilityId, AbilityId]>(() => JSON.parse(localStorage.getItem('hha_ab') ?? '["shockwave","blink"]'));
  const [lobby, setLobby] = useState<LobbyState | null>(null);
  const [party, setParty] = useState<PartyState | null>(null);
  const [match, setMatch] = useState<MatchStart | null>(null);
  const [result, setResult] = useState<MatchResult | null>(null);
  const [toast, setToast] = useState('');
  const [shop, setShop] = useState<ShopItem[]>([]);
  const [ready, setReady] = useState(false);
  const [dojoKind, setDojoKind] = useState<'tutorial' | 'free'>('tutorial');
  const [showSettings, setShowSettings] = useState(false);
  const [prog, setProg] = useState(0);
  useEffect(() => { const off = onProgress(setProg); loadAssets().then(() => setReady(true)).catch((e) => { console.error(e); setToast('Could not load game assets'); }); return off; }, []);

  // soundtrack: calm menu theme; battle theme in matches that heats up with the match
  useEffect(() => { music.play(screen === 'game' && match && match.mode !== 'dojo' && !result ? 'battle' : 'menu'); }, [screen, match, result]);
  useEffect(() => {
    whenAudioUnlocked(() => music.resume());
    const sub = (sn: Snapshot) => {
      const hot = sn.events?.some((e) => e.id === 'laststand') || (sn.alive <= 4 && sn.phase === 'live');
      music.intensity(sn.phase !== 'live' ? 0.25 : hot ? 1 : sn.zone && sn.zone.shrinkIn === 0 ? 0.65 : 0.42);
    };
    snapSubs.add(sub);
    return () => { snapSubs.delete(sub); };
  }, []);
  useEffect(() => {
    const hello = () => {
      setConnected(true);
      socket.emit('hello', { token: localStorage.getItem('hha_token') ?? undefined, name: localStorage.getItem('hha_name') ?? undefined }, (p: Profile) => {
        setProfile(p); localStorage.setItem('hha_token', p.token); localStorage.setItem('hha_name', p.name);
        // invite link: ?party=CODE drops you straight into a friend's party
        const inv = new URLSearchParams(location.search).get('party');
        if (inv && !isOffline()) { socket.emit('party:join', inv.toUpperCase().slice(0, 8)); history.replaceState(null, '', location.pathname); }
      });
      socket.emit('shop:list', (items: ShopItem[]) => setShop(items));
    };
    if (socket.connected) hello();
    socket.on('connect', hello);
    socket.on('disconnect', () => setConnected(false));
    socket.on('stats', (s: { online: number; matches: number }) => setOnline(s));
    socket.on('netmode', () => setNet((n) => n + 1));
    socket.on('profile', (p: Profile) => setProfile(p));
    socket.on('lobby', (l: LobbyState | null) => setLobby(l));
    socket.on('party', (p: PartyState | null) => setParty(p));
    socket.on('toast', (m: string) => { setToast(m); setTimeout(() => setToast(''), 2200); });
    socket.on('match:start', (m: MatchStart) => { clearSnaps(); meta.you = m.you; setMatch(m); setLobby(null); setResult(null); setScreen('game'); });
    socket.on('match:end', (r: MatchResult) => { setResult(r); document.exitPointerLock?.(); });
    return () => { socket.removeAllListeners(); };
  }, []);

  useEffect(() => { localStorage.setItem('hha_ab', JSON.stringify(abilities)); }, [abilities]);

  const leaveMatch = () => { socket.emit('match:leave'); document.exitPointerLock?.(); setMatch(null); setResult(null); setScreen('menu'); clearSnaps(); };
  const play = () => { initAudio(); sfx.ui(); socket.emit('queue:join', { mode, difficulty, abilities }); };
  const updateCos = (c: Partial<Cosmetics>) => profile && socket.emit('profile:update', { cosmetics: { ...profile.cosmetics, ...c } });

  if (!ready) {
    return (
      <div className="loading">
        <div className="logo big">HUSSS HUSS<span>ARENA</span></div>
        <div className="load-bar"><div style={{ width: `${Math.round(prog * 100)}%` }} /></div>
        <div className="load-text">Loading fighters · {Math.round(prog * 100)}%</div>
      </div>
    );
  }

  if (screen === 'game' && match) {
    return (
      <div className="game-root" onPointerDown={() => initAudio()}>
        <Game mode={match.mode} />
        <Hud onLeave={leaveMatch} />
        {match.mode === 'dojo' && <DojoOverlay kind={dojoKind} onLeave={leaveMatch} />}
        <EmoteWheel profile={profile} />
        {isTouchDevice() && !result && <TouchControls />}
        <DebugOverlay />
        {result && <ResultsCard result={result} modeName={MODES[match.mode].name} onBack={leaveMatch} />}
      </div>
    );
  }

  const level = profile?.level ?? 1;
  const lvInfo = levelInfo(profile?.xp ?? 0);

  return (
    <div className="menu-root" onPointerDown={() => initAudio()}>
      <DebugOverlay />
      <header className="topbar">
        <div className="logo">HUSSS HUSS<span>ARENA</span></div>
        <nav>
          {(['menu', 'locker', 'armory', 'progress', 'ranks', 'shop'] as Screen[]).map((s) => (
            <button key={s} className={`tab ${screen === s ? 'active' : ''}`} onClick={() => setScreen(s)}>{TAB_NAMES[s]}</button>
          ))}
        </nav>
        <div className="profile-chip">
          {profile && <RankBadge rp={profile.rp ?? 0} small />}
          <div className="lvl">{level}</div>
          {profile?.creator && <div className="creator-chip" title="Creator: everything unlocked">CREATOR</div>}
          <div>
            <input className="name-input" defaultValue={profile?.name} key={profile?.name} maxLength={16}
              onBlur={(e) => { socket.emit('profile:update', { name: e.target.value }); localStorage.setItem('hha_name', e.target.value); }} />
            <div className="xp"><div style={{ width: `${(lvInfo.into / lvInfo.need) * 100}%` }} /></div>
          </div>
          <div className="coins">◆ {profile?.coins ?? 0}</div>
          <div className={`dot ${connected ? 'on' : ''}`} title={connected ? 'Online' : 'Offline'} />
          <button className="icon-btn" onClick={() => setShowSettings(true)} aria-label="Settings"><GearIcon /></button>
        </div>
      </header>

      {profile && screen === 'armory' && <main className="menu-full"><Armory profile={profile} /></main>}
      {profile && screen === 'progress' && <main className="menu-full"><ProgressScreen profile={profile} /></main>}
      {screen === 'ranks' && <main className="menu-full"><Leaderboard /></main>}
      <main className="menu-main" style={{ display: ['armory', 'progress', 'ranks'].includes(screen) ? 'none' : undefined }}>
        <section className="preview">
          {profile && <Preview cos={profile.cosmetics} />}
          <div className="preview-name"><span>Fighter</span><b>{CHARACTER_NAMES[profile?.cosmetics.character ?? 0]}</b></div>
          <div className="preview-hint">Drag to rotate</div>
        </section>

        {screen === 'menu' && (
          <aside className="side">
            <div className="panel">
              <div className="eyebrow">Game mode</div>
              {(Object.keys(MODES) as ModeId[]).filter((m) => m !== 'dojo').map((m) => (
                <button key={m} className={`mode ${mode === m ? 'active' : ''}`} onClick={() => setMode(m)}>
                  <b>{MODES[m].name}</b><span>{MODES[m].desc}</span>
                </button>
              ))}
              <div className="row-inline">
                <span className="eyebrow">Bot difficulty</span>
                <div className="seg">{(['easy', 'normal', 'hard'] as const).map((d) => <button key={d} className={difficulty === d ? 'active' : ''} onClick={() => setDifficulty(d)}>{d}</button>)}</div>
              </div>
            </div>

            <div className="panel dojo-card">
              <div className="dc-head"><div><div className="eyebrow">Midori Dojo</div><b>Learn from the Master</b></div><span className="dc-count">{(() => { try { return JSON.parse(localStorage.getItem('hha_dojo_done') ?? '[]').length; } catch { return 0; } })()}/{LESSONS.length} lessons</span></div>
              <p className="muted">Movement, parries, Huss-Smashes and named combos, taught and demonstrated by Master Midori. Or practise freely on training dummies.</p>
              <div className="row-inline">
                <button className="btn small" disabled={!connected || !profile || !!lobby} onClick={() => { setDojoKind('tutorial'); initAudio(); sfx.ui(); socket.emit('queue:join', { mode: 'dojo', difficulty: 'hard', abilities }); }}>Tutorial</button>
                <button className="btn ghost small" disabled={!connected || !profile || !!lobby} onClick={() => { setDojoKind('free'); initAudio(); sfx.ui(); socket.emit('queue:join', { mode: 'dojo', difficulty: 'hard', abilities }); }}>Free practice</button>
              </div>
            </div>
            {lobby ? (
              <div className="panel lobby">
                <div className="eyebrow">Matchmaking · {MODES[lobby.mode].name}</div>
                <h3>{lobby.startsIn > 0 ? `Starting in ${lobby.startsIn}s` : 'Launching…'}</h3>
                <p className="muted">{lobby.slots.filter((s) => !s.bot).length} player(s) found. Empty slots are filled with AI bots.</p>
                <div className="slots">{lobby.slots.map((s, i) => <div key={i} className={`slot ${s.bot ? 'bot' : 'human'}`}>{s.bot ? 'BOT' : s.name}</div>)}</div>
                <button className="btn ghost" onClick={() => socket.emit('queue:leave')}>Cancel</button>
              </div>
            ) : (<>
              <div className={`net-pill ${isOffline() ? 'off' : connected ? 'on' : ''}`}>{isOffline() ? 'Offline · vs bots' : !connected ? 'Connecting to the arena…' : `${online?.online ?? 1} online · ${online?.matches ?? 0} live match${online?.matches === 1 ? '' : 'es'}`}</div>
              <button className="btn play" disabled={!connected || !profile} onClick={play}>PLAY</button>
            </>)}

            <div className="panel">
              <div className="eyebrow">Party</div>
              {party ? (
                <>
                  <p>Invite code <b className="code">{party.code}</b></p>
                  <button className="btn small" onClick={() => { const link = `${location.origin}/?party=${party.code}`; navigator.clipboard?.writeText(link).then(() => { setToast('Invite link copied: send it to a friend'); setTimeout(() => setToast(''), 2600); }).catch(() => { setToast(link); setTimeout(() => setToast(''), 6000); }); }}>Copy invite link</button>
                  {party.members.map((m) => <div key={m.id} className="member">{m.name}{m.id === party.leader && <em>leader</em>}</div>)}
                  <button className="btn ghost small" onClick={() => socket.emit('party:leave')}>Leave party</button>
                </>
              ) : isOffline() ? <p className="muted">Offline: couldn't reach the online arena, so matches run in your browser against AI bots. Reload to try again.</p> : <PartyJoin />}
            </div>
          </aside>
        )}

        {screen === 'locker' && profile && (
          <aside className="side">
            <div className="panel">
              <div className="eyebrow">Character</div>
              <div className="grid">{shop.filter((i) => i.kind === 'character').map((i) => (
                <ItemBtn key={i.id} item={i} profile={profile} active={profile.cosmetics.character === i.value} onPick={() => updateCos({ character: i.value as number })} />
              ))}</div>
              <div className="eyebrow">Hair</div>
              <div className="grid">{shop.filter((i) => i.kind === 'hair').map((i) => (
                <ItemBtn key={i.id} item={i} profile={profile} active={profile.cosmetics.hair === i.value} onPick={() => updateCos({ hair: i.value as number })} />
              ))}</div>
              <div className="eyebrow">Outfit colour</div>
              <Swatches shop={shop} profile={profile} value={profile.cosmetics.primary} onPick={(c) => updateCos({ primary: c })} />
              <div className="eyebrow">Accent colour</div>
              <Swatches shop={shop} profile={profile} value={profile.cosmetics.accent} onPick={(c) => updateCos({ accent: c })} />
            </div>
            <div className="panel">
              <div className="eyebrow">Skin</div>
              <div className="skin-grid">{shop.filter((i) => i.kind === 'skin' && (!i.creator || profile.unlocked.includes(i.id))).map((i) => {
                const owned = profile.unlocked.includes(i.id);
                const active = (profile.cosmetics.skin ?? 'none') === i.value;
                return (
                  <button key={i.id} className={`skin-card ${active ? 'active' : ''} ${i.creator ? 'creator' : ''}`} disabled={!owned} title={i.desc} onClick={() => updateCos({ skin: i.value as string })}>
                    <span className="skin-sw" style={{ background: SKIN_SWATCH[i.value as string] ?? `linear-gradient(135deg, ${profile.cosmetics.primary} 0 55%, ${profile.cosmetics.accent} 55%)` }} />
                    <b>{i.name}</b>
                    <em style={{ color: i.rarity === 'Creator' ? '#202720' : undefined }}><i style={{ background: COS_RARITY_COLOR[(i.rarity ?? 'Common') as CosRarity] }} />{owned ? i.rarity : `◆ ${i.price}`}</em>
                  </button>
                );
              })}</div>
              <div className="eyebrow">Emotes · hold T in a match</div>
              <div className="emote-grid">{shop.filter((i) => i.kind === 'emote' && (!i.creator || profile.unlocked.includes(i.id))).map((i) => {
                const owned = profile.unlocked.includes(i.id);
                return (
                  <button key={i.id} className="emote-chip" onClick={() => { previewEmote.id = i.value as string; previewEmote.at = performance.now(); }} title="Preview on your fighter">
                    <i style={{ background: COS_RARITY_COLOR[(i.rarity ?? 'Common') as CosRarity] }} />{i.name}{!owned && <small>◆{i.price}</small>}
                  </button>
                );
              })}</div>
            </div>
            <div className="panel">
              <div className="eyebrow">Abilities (Q / E)</div>
              {[0, 1].map((slot) => (
                <div key={slot} className="row-inline">
                  <kbd>{slot === 0 ? 'Q' : 'E'}</kbd>
                  <select value={abilities[slot]} onChange={(e) => { const n = [...abilities] as [AbilityId, AbilityId]; n[slot] = e.target.value as AbilityId; if (n[0] !== n[1]) setAbilities(n); }}>
                    {(Object.keys(ABILITIES) as AbilityId[]).map((a) => <option key={a} value={a} disabled={ABILITIES[a].level > level}>{ABILITIES[a].name} — {ABILITIES[a].level > level ? `unlocks at level ${ABILITIES[a].level}` : ABILITIES[a].desc}</option>)}
                  </select>
                </div>
              ))}
            </div>
          </aside>
        )}

        {screen === 'shop' && profile && (
          <aside className="side">
            <div className="panel">
              <div className="eyebrow">Shop · earned coins only, cosmetic only</div>
              <p className="muted">Coins come from playing: +10 per match, +5 per elimination, +50 for a win. Characters unlock by level.</p>
              <div className="shop-list">
                {shop.filter((i) => (i.price > 0 || i.level) && !i.creator).sort((a, b) => (b.kind === 'skin' ? 1 : 0) - (a.kind === 'skin' ? 1 : 0)).map((i) => {
                  const owned = profile.unlocked.includes(i.id);
                  return (
                    <div key={i.id} className={`shop-item ${i.rarity ? 'rar' : ''}`} style={i.rarity ? { borderLeftColor: COS_RARITY_COLOR[i.rarity as CosRarity] } : undefined}>
                      {i.kind === 'color' ? <span className="sw" style={{ background: i.value as string }} /> : i.kind === 'skin' ? <span className="sw" style={{ background: SKIN_SWATCH[i.value as string] }} /> : <span className="kind">{i.kind}</span>}
                      <b>{i.name}</b>
                      {owned ? <em>Owned</em> : i.level ? <em>Level {i.level}</em> : (
                        <button className="btn small" disabled={profile.coins < i.price} onClick={() => socket.emit('shop:buy', i.id)}>◆ {i.price}</button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="panel stats-panel">
              <div><b>{profile.matches}</b>matches</div><div><b>{profile.wins}</b>wins</div><div><b>{profile.kills}</b>elims</div>
            </div>
          </aside>
        )}
      </main>
      {toast && <div className="toast">{toast}</div>}
      {showSettings && <SettingsPanel onClose={() => setShowSettings(false)} />}
    </div>
  );
}

function PartyJoin() {
  const [code, setCode] = useState('');
  return (
    <div className="row-inline">
      <button className="btn small" onClick={() => socket.emit('party:create')}>Create party</button>
      <input placeholder="Code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={5} />
      <button className="btn ghost small" onClick={() => socket.emit('party:join', code)}>Join</button>
    </div>
  );
}

function ItemBtn({ item, profile, active, onPick }: { item: ShopItem; profile: Profile; active: boolean; onPick: () => void }) {
  const owned = profile.unlocked.includes(item.id);
  return (
    <button className={`item ${active ? 'active' : ''}`} disabled={!owned} onClick={onPick} title={owned ? '' : item.level ? `Unlocks at level ${item.level}` : 'Buy in the shop'}>
      {item.name}{!owned && <small>{item.level ? `Lv ${item.level}` : `◆${item.price}`}</small>}
    </button>
  );
}

function Swatches({ shop, profile, value, onPick }: { shop: ShopItem[]; profile: Profile; value: string; onPick: (c: string) => void }) {
  return (
    <div className="swatches">
      {shop.filter((i) => i.kind === 'color').map((i) => {
        const owned = profile.unlocked.includes(i.id);
        return <button key={i.id} title={owned ? i.name : `${i.name} — shop`} disabled={!owned} className={`swatch ${value === i.value ? 'active' : ''}`} style={{ background: i.value as string }} onClick={() => onPick(i.value as string)} />;
      })}
    </div>
  );
}

function Preview({ cos }: { cos: Cosmetics }) {
  const get = () => {
    const e = previewEmote;
    p.em = e.id && performance.now() - e.at < Math.min(5, EMOTES[e.id as EmoteId]?.dur ?? 2) * 1000 ? e.id : undefined;
    return p;
  };
  const p = useMemo<RenderPlayer>(() => ({
    id: 'preview', n: '', bot: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, r: 0, mv: 0, ch: 0, ct: 0, rs: 0, lv: 0, hp: 100, w: 'katana', st: 'idle', an: '', at: 0, k: 0, cos, cd1: 0, cd2: 0, ab: ['shockwave', 'blink'],
    rx: 0, ry: 0, rz: 0, ryaw: Math.PI,
  }), [cos]);
  return (
    <Canvas shadows camera={{ position: [0, 1.3, 4.2], fov: 34 }} dpr={[1, 2]} gl={{ toneMapping: THREE.NeutralToneMapping }}>
      <hemisphereLight args={['#FFFFFF', '#B9D9A6', 0.9]} />
      <directionalLight position={[3, 5, 4]} intensity={2.2} castShadow />
      <directionalLight position={[-4, 3, -3]} intensity={0.8} color="#E6F6DA" />
      <Character key={`${cos.character}-${cos.hair}-${cos.primary}-${cos.accent}-${cos.skin ?? ''}`} cos={cos} weapon="katana" get={get} isYou showTag={false} preview />
      <ContactShadows position={[0, 0, 0]} opacity={0.35} scale={4} blur={2.4} far={2} color="#202720" />
      <OrbitControls target={[0, 1.0, 0]} enablePan={false} enableZoom={false} minPolarAngle={1.1} maxPolarAngle={1.7} />
    </Canvas>
  );
}
