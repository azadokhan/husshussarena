import { useEffect, useState } from 'react';
import { settings, type Quality } from '../game/settings';
import { isOffline } from '../net';

/** Graphics + controls settings panel (shared by menu and in-game). */
export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const [s, setS] = useState(settings.get());
  useEffect(() => settings.sub(setS), []);
  const [showCode, setShowCode] = useState(false);
  const [useCode, setUseCode] = useState('');
  const token = localStorage.getItem('hha_token') ?? '';
  return (
    <div className="modal" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card">
        <div className="modal-head"><h3>Settings</h3><button className="x" onClick={onClose} aria-label="Close">×</button></div>
        <div className="set-row">
          <div><b>Graphics quality</b><span>Low turns off shadows, post-processing, grass, outlines and afterimages for weaker computers.</span></div>
          <div className="seg">{(['low', 'medium', 'high'] as Quality[]).map((q) => <button key={q} className={s.quality === q ? 'active' : ''} onClick={() => settings.set({ quality: q })}>{q}</button>)}</div>
        </div>
        <div className="set-row">
          <div><b>Mouse sensitivity</b><span>{s.sens.toFixed(2)}×</span></div>
          <input type="range" min={0.3} max={2.5} step={0.05} value={s.sens} onChange={(e) => settings.set({ sens: Number(e.target.value) })} />
        </div>
        <div className="set-row">
          <div><b>Field of view</b><span>{s.fov}°</span></div>
          <input type="range" min={60} max={95} step={1} value={s.fov} onChange={(e) => settings.set({ fov: Number(e.target.value) })} />
        </div>
        <div className="set-row">
          <div><b>Sound volume</b><span>{Math.round(s.volume * 100)}%</span></div>
          <input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => settings.set({ volume: Number(e.target.value) })} />
        </div>
        <div className="set-row">
          <div><b>Music</b><span>{Math.round((s.musicVolume ?? 0.5) * 100)}%</span></div>
          <input type="range" min={0} max={1} step={0.05} value={s.musicVolume ?? 0.5} onChange={(e) => settings.set({ musicVolume: Number(e.target.value) })} />
        </div>
        <div className="set-row">
          <div><b>Camera shake</b><span>Impact shake on heavy hits and slams.</span></div>
          <button className={`toggle ${s.shake ? 'on' : ''}`} onClick={() => settings.set({ shake: !s.shake })} aria-pressed={s.shake}><i /></button>
        </div>
        <div className="set-row">
          <div><b>Motion blur &amp; speed FX</b><span>Camera motion blur, dash speed lines and impact punch. Needs Medium or High quality.</span></div>
          <button className={`toggle ${s.motionBlur ? 'on' : ''}`} onClick={() => settings.set({ motionBlur: !s.motionBlur })} aria-pressed={s.motionBlur}><i /></button>
        </div>
        {!isOffline() && token && token !== 'local' && (
          <div className="set-row account">
            <div><b>Account code</b><span>Your progress (and your name) live on the server. Paste this code on another device or browser to play as you there. Keep it secret: anyone with it can use your account.</span></div>
            <div className="acct">
              <code>{showCode ? token : '•'.repeat(18)}</code>
              <button className="btn ghost small" onClick={() => setShowCode((v) => !v)}>{showCode ? 'Hide' : 'Show'}</button>
              <button className="btn small" onClick={() => navigator.clipboard?.writeText(token)}>Copy</button>
            </div>
            <div className="acct">
              <input placeholder="Paste a code from your other device" value={useCode} onChange={(e) => setUseCode(e.target.value.trim())} />
              <button className="btn small" disabled={useCode.length < 20} onClick={() => { localStorage.setItem('hha_token', useCode); localStorage.removeItem('hha_name'); location.reload(); }}>Use code</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
