import { useEffect, useState } from 'react';
import { adviceStatus, ADVICE_STATUS_TEXT, type AdviceStatus } from '../advice/client';
import { RISK_FACTORS, type RiskFactor } from '../model/params';
import type { AppState } from '../store';
import { Seg, Switch } from './bits';
import { alertUser, canNotify, canVibrate, enableNotifications } from '../services';
import { Art } from './LowPolyIcons';

interface Props {
  s: AppState;
  set: (patch: Partial<AppState>) => void;
  online: boolean;
  swReady: boolean;
  onEvidence: () => void;
}

export function SettingsScreen({ s, set, online, swReady, onEvidence }: Props) {
  const [notifyNote, setNotifyNote] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<AdviceStatus | null>(null);
  useEffect(() => {
    let live = true;
    setAiStatus(null);
    adviceStatus(online, s.useClaude).then((st) => { if (live) setAiStatus(st); });
    return () => { live = false; };
  }, [online, s.useClaude]);
  const onNotify = async (on: boolean) => {
    if (!on) { set({ notify: false }); setNotifyNote(null); return; }
    const ok = await enableNotifications();
    set({ notify: ok });
    setNotifyNote(ok ? null : canNotify()
      ? 'Notifications are blocked for this site. Allow them in the browser\'s site settings, then switch this on again.'
      : 'This browser can\'t show notifications. On iPhone, add FrostCast to the Home Screen first (Share, then Add to Home Screen).');
  };
  const toggleRisk = (rf: RiskFactor) =>
    set({ riskFactors: s.riskFactors.includes(rf) ? s.riskFactors.filter((x) => x !== rf) : [...s.riskFactors, rf] });

  return (
    <div className="grid" style={{ gap: 16 }}>
      <section className="slab t1 reveal">
        <h2><Art name="snow" /> <span>Settings</span></h2>
        <div className="control"><span className="lbl">Units</span>
          <Seg label="Units" value={s.units} options={{ us: '°F · mph', metric: '°C · km/h' }} onChange={(units) => set({ units })} />
        </div>
        <div className="control"><Switch label="Spoken warnings" desc="Cues at 10 and 5 minutes while you're outside" checked={s.voice} onChange={(voice) => set({ voice })} /></div>
        <div className="control">
          <Switch label="Notifications" desc="The same warnings when your screen is off or FrostCast is in the background" checked={s.notify} onChange={onNotify} />
          {notifyNote && <p className="muted" style={{ margin: 0, fontSize: 12 }}>{notifyNote}</p>}
        </div>
        <div className="control">
          <Switch label="Vibrate" desc={canVibrate() ? 'Buzz with each warning, for a phone in a pocket' : 'Not supported in this browser (iPhone Safari blocks it)'} checked={s.vibrate && canVibrate()} onChange={(vibrate) => set({ vibrate })} />
        </div>
        <div className="control">
          <button className="btn ghost small" onClick={() => alertUser('Test warning. About 5 minutes to clumsy hands. Warm them soon.', { voice: s.voice, vibrate: s.vibrate, notify: s.notify, urgent: true })}>
            Send a test warning
          </button>
        </div>
        <div className="control"><Switch label="AI advice (Claude)" desc="Off = on-device advice only. Warnings never depend on it." checked={s.useClaude} onChange={(useClaude) => set({ useClaude })} /></div>
        <p className={`ai-status ai-${aiStatus ?? 'checking'}`}>{aiStatus ? ADVICE_STATUS_TEXT[aiStatus] : 'Checking the advice service…'}</p>
        <div className="control"><Switch label="Add my location to forecast images" desc="Bring a friend shares only your trip details." checked={s.shareLocation} onChange={(shareLocation) => set({ shareLocation })} /></div>
      </section>

      <section className="slab reveal">
        <h2><Art name="cross" /> <span>Risk factors</span> <span className="hint">optional · widens the bands</span></h2>
        <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>These lower and spread out blood flow to your hands and feet in the model. Nothing here is required, and it stays on this device.</p>
        <div className="seg">
          {(Object.keys(RISK_FACTORS) as RiskFactor[]).map((rf) => (
            <button key={rf} type="button" aria-pressed={s.riskFactors.includes(rf)} onClick={() => toggleRisk(rf)}>{RISK_FACTORS[rf].label}</button>
          ))}
        </div>
      </section>

      <section className="slab reveal">
        <h2><Art name="people" /> <span>Personalization</span></h2>
        <p style={{ margin: 0 }}>Perfusion multiplier: <b className="mono">{s.perfusionMult.toFixed(2)}</b> <span className="muted">(1.00 = typical; lower = your hands cool faster)</span></p>
        <p className="muted" style={{ fontSize: 14 }}>Each Full hand check outside nudges this number. {s.checks.length} check{s.checks.length === 1 ? '' : 's'} so far.</p>
        <button className="btn ghost small" onClick={() => set({ perfusionMult: 1, checks: [] })}>Reset to typical</button>
      </section>

      <section className="slab t3 reveal">
        <h2><Art name="snow" /> <span>About</span></h2>
        <button className="btn ghost small" onClick={onEvidence}>See evidence and model checks in Stats</button>
        <p className="muted" style={{ fontSize: 14 }}>
          Status: {online ? 'online' : 'offline'} · {swReady ? 'saved for offline use' : 'offline cache not ready yet'}. The model, thresholds, warnings and voice cues all run on this device.
        </p>
        <p className="notice"><b>Screening aid, not clinically validated.</b> FrostCast never diagnoses frostbite. If skin turns white, grey or waxy, or stays numb after rewarming, get medical help.</p>
      </section>
    </div>
  );
}
