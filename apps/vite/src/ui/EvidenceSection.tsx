import { useMemo, useState } from 'react';
import { ACGIH_ROWS, ACGIH_WIND_MPH, type AcgihCell } from '../model/shift';
import { budidhaCheck } from '../model/validation';
import { useWorkerResult } from '../model/usePlan';
import { num } from '../fmt';
import { Art } from './LowPolyIcons';

const asMin = (c: AcgihCell) => (c === 'none' ? 240 : c === 'stop' ? 0 : c.work);
const cellLabel = (c: AcgihCell) => (c === 'none' ? 'no limit' : c === 'stop' ? 'stop' : `${c.work}`);
const modelLabel = (m: number) => (m >= 240 ? 'no limit' : m === 0 ? 'stop' : `${m}`);
type Verdict = 'agree' | 'stricter' | 'looser';
/**
 * Like-for-like matching: ACGIH's "120 min, 1 break" is its normal-breaks level, so a model answer of
 * 120 min or more (or no limit) agrees with it; "stop" agrees with a model answer of 10 min or less.
 */
function verdict(acgih: number, model: number): Verdict {
  if (acgih === model) return 'agree';
  if (acgih >= 120 && model >= 120) return 'agree';
  if (acgih === 0 && model <= 10) return 'agree';
  if (acgih === 0 || model === 0) return model < acgih ? 'stricter' : 'looser';
  const r = model / acgih;
  return r >= 0.67 && r <= 1.5 ? 'agree' : r < 1 ? 'stricter' : 'looser';
}
const T = ' ';

export function EvidenceSection() {
  const [run, setRun] = useState(false);
  const [nose, setNose] = useState(true);
  const { result, pending } = useWorkerResult<{ all: number[][]; noNose: number[][] }>(
    run ? { kind: 'grid', gear: { gloves: 'mittens', boots: 'winter', headwear: 'hatMask' } } : null,
  );
  const grid = result ? (nose ? result.all : result.noNose) : null;
  const tally = useMemo(() => {
    if (!grid) return null;
    const still = { agree: 0, n: 0 }, windy = { agree: 0, stricter: 0, looser: 0, n: 0 };
    ACGIH_ROWS.forEach((r, i) => r.cells.forEach((c, j) => {
      const v = verdict(asMin(c), grid[i][j]);
      if (j === 0) { still.n++; if (v === 'agree') still.agree++; }
      else { windy.n++; if (v === 'agree') windy.agree++; if (v === 'stricter') windy.stricter++; if (v === 'looser') windy.looser++; }
    }));
    return { still, windy };
  }, [grid]);
  const b = useMemo(() => budidhaCheck(), []);
  return (
    <section className="slab t3 reveal span-all">
      <h2><Art name="book" /> <span>Evidence</span> <span className="hint">how the model compares with published numbers</span></h2>

      <h3 className="ev-h">1. Against the official work/warm-up table (ACGIH)</h3>
      <p className="plain-sub">
        ACGIH publishes how long to work outside before a 10-minute warm-up, for a 4-hour shift of heavy work. The model was never tuned to this table.
        Here it plans the same shift for a well-dressed worker (mittens, winter boots, hat and face mask) and we read off the longest work period that keeps the typical worker free of frostbite risk.
      </p>
      {!run ? (
        <button className="btn ghost small" onClick={() => setRun(true)}>Run the comparison (a few seconds)</button>
      ) : pending || !grid ? <p className="muted">Simulating 55 shifts…</p> : (
        <>
          <div className="seg" style={{ maxWidth: 420, marginBottom: 12 }}>
            <button aria-pressed={nose} onClick={() => setNose(true)}>All body parts</button>
            <button aria-pressed={!nose} onClick={() => setNose(false)}>Leave out the nose</button>
          </div>
          {tally && (
            <p className="plain-lead" style={{ fontSize: 17 }}>
              In still air the model agrees with ACGIH in <b>{tally.still.agree} of {tally.still.n}</b> rows.
              With wind it agrees in <b>{tally.windy.agree} of {tally.windy.n}</b> cells, is stricter in <b>{tally.windy.stricter}</b> and more lenient in <b>{tally.windy.looser}</b>.
            </p>
          )}
          <div className="table-wrap">
            <table className="ev-grid">
              <thead><tr><th>Air °F</th>{ACGIH_WIND_MPH.map((w) => <th key={w}>{w === 0 ? 'No wind' : `${w} mph`}</th>)}</tr></thead>
              <tbody>
                {ACGIH_ROWS.map((r, i) => (
                  <tr key={r.label}>
                    <td>{r.label}</td>
                    {r.cells.map((c, j) => (
                      <td key={j} className={`ev-${verdict(asMin(c), grid[i][j])}`}>
                        <span>ACGIH {cellLabel(c)}</span><span>Model {modelLabel(grid[i][j])}</span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="legend chart-legend" style={{ marginTop: 8 }}>
            <span><i className="ev-key ev-agree" />agrees (within ×1.5; 120+ counts as normal breaks, ≤10 min as stop)</span>
            <span><i className="ev-key ev-stricter" />model stricter</span>
            <span><i className="ev-key ev-looser" />model more lenient</span>
          </div>
          <p className="plain-sub" style={{ marginTop: 12 }}>
            <b>What this shows.</b> In still air the model lands on ACGIH's numbers in most rows, including 55 vs 55{T}min at −30 to −34{T}°F and 40 vs 40 at −35 to −39{T}°F, without being fitted to the table.
            With wind it is stricter in many cells, and every one of those comes from the nose: leave the nose out and the model is never stricter than ACGIH.
            The National Weather Service wind chill chart, a separate source, points the same way: the engine warns about a bare nose or ears about 5× sooner than the chart (docs/CALIBRATION.md).
            Two independent references agree that the engine's nose cools too fast in wind, so that is the next thing to recalibrate. Until then the app errs early for the face.
          </p>
        </>
      )}

      <h3 className="ev-h">2. Other anchors</h3>
      <ul className="shift-facts">
        <li><b>Hand cooling (used to tune the hands)</b><span>Bare hand, 10{T}°C still air, 10{T}min: published 19.5{T}°C (Budidha &amp; Kyriacou 2018, n{T}={T}15). Model median {num(b.typical, 1)}{T}°C, 80% of people {num(b.lo, 1)}–{num(b.hi, 1)}{T}°C. Calibration, not validation.</span></li>
        <li><b>Clumsy hands at 15{T}°C finger skin</b><span>Heus, Daanen &amp; Havenith 1995, “Physiological criteria for functioning of hands in the cold: a review”, Applied Ergonomics 26:5–13. Above 15{T}°C there is little loss of hand performance.</span></li>
        <li><b>Frostbite risk at 2{T}°C skin, freezing at −0.55{T}°C</b><span>Handford et al. 2014: the highest skin temperature with reported injury, and the usual tissue freezing point. The app warns at 2{T}°C, the cautious end.</span></li>
        <li><b>NWS wind chill chart (held out)</b><span>Face-skin frostbite times. The engine is about 5× more cautious for bare nose and ears. Kept visible as a known gap, not tuned away.</span></li>
      </ul>
    </section>
  );
}
