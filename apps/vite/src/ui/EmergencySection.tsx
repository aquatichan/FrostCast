import { phoneCare } from '../model/phone';
import { Icon } from './bits';
import { Art } from './LowPolyIcons';
import { fmtTemp, fmtWind, tempUnit, upcomingHours, windUnit, type UnitSystem, type WeatherReading } from '../services';

export function LocalBar({ weather, live, units, online, onWeather }: {
  weather: WeatherReading | null; live: boolean; units: UnitSystem; online: boolean; onWeather: () => void;
}) {
  if (!weather || !live) {
    return (
      <section className="slab t2 reveal span-all local-bar">
        <div>
          <h2 className="local-title">Start with the weather where you are</h2>
          <p className="why">FrostCast turns your local temperature and wind into minutes until your fingers, nose and feet are at risk. Your location stays on this device.</p>
        </div>
        <button className="btn primary" onClick={onWeather}><Icon name="locate" /> Use my local weather</button>
      </section>
    );
  }
  const next = upcomingHours(weather, 12) ?? [];
  const coldest = next.reduce<(typeof next)[number] | null>((m, h) => (!m || h.airC < m.airC ? h : m), null);
  const mins = Math.round((Date.now() - weather.fetchedAt) / 60000);
  const age = mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : `${Math.round(mins / 60)} h ago`;
  const hour = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric' });
  return (
    <section className="slab reveal span-all local-bar">
      <div className="local-now">
        <span className="local-temp">{fmtTemp(weather.airC, units)}{tempUnit(units)}</span>
        <span className="local-meta">where you are now · wind {fmtWind(weather.windMs, units)} {windUnit(units)}
          {coldest && <> · coldest in the next 12 h: {fmtTemp(coldest.airC, units)}{tempUnit(units)} at {hour(coldest.t)}</>}</span>
      </div>
      <div className="local-actions">
        <span className="why">{online ? `updated ${age}` : `saved ${age} (offline)`}</span>
        <button className="btn ghost small" onClick={onWeather}><Icon name="locate" /> Refresh</button>
      </div>
    </section>
  );
}

export function PhoneCard({ airC }: { airC: number }) {
  const care = phoneCare(airC);
  return (
    <section className="slab t3 reveal phone-card">
      <h2><Art name="phone" /> <span>Your phone</span> <span className="hint">estimated from the air temperature</span></h2>
      <p className={`phone-title ${care.risk}`}>{care.title}</p>
      <ul className="tips">{care.tips.map((t) => <li key={t}>{t}</li>)}</ul>
      <p className="why">Phone makers rate phones for about 0 to 35 °C. FrostCast cannot read your phone's temperature from a web page, so this is guidance, not a reading.</p>
    </section>
  );
}

const STEPS: { h: string; t: string }[] = [
  { h: 'Get inside', t: 'Remove wet or tight clothing, rings and watches before swelling starts.' },
  { h: 'Rewarm in warm water', t: 'Use water around 37–39 °C (comfortable to an elbow, never hot) for 15 to 30 minutes, until color and feeling return.' },
  { h: 'Do not rub or use dry heat', t: 'Rubbing, snow, a heater or a hairdryer damage numb skin. Do not walk on frostbitten feet if you can avoid it.' },
  { h: 'Only rewarm if it will stay warm', t: 'Thawing and refreezing causes far more damage than staying cold a little longer until you reach shelter.' },
  { h: 'Expect it to hurt', t: 'Burning, throbbing and blisters on the way back are normal. Do not pop blisters.' },
];

export function FirstAid() {
  return (
    <section className="slab t3 reveal first-aid">
      <h2><Art name="cross" /> <span>If frostbite may have started</span></h2>
      <details>
        <summary>Show first-aid steps</summary>
        <ol className="steps">
          {STEPS.map((s) => <li key={s.h}><strong>{s.h}.</strong> {s.t}</li>)}
        </ol>
        <p className="urgent">
          <strong>Get medical care</strong> if skin is white, grey, waxy or hard, if numbness lasts after rewarming, or if blisters turn dark.
          <strong> Call emergency services</strong> if someone is also shivering hard then stops, is confused, or is slurring speech. Those are signs of hypothermia.
        </p>
        <p className="why">General first-aid guidance from public health sources. FrostCast does not diagnose, and this is not a substitute for medical care.</p>
      </details>
    </section>
  );
}
