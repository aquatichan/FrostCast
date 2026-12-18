import { useMemo, useState } from 'react';
import { ACGIH_ROWS, ACGIH_WIND_MPH, type AcgihCell } from '../model/shift';
import { summarize, validationRows } from '../model/validation';
import { useWorkerResult } from '../model/usePlan';
import { num, pct, THIN } from '../fmt';
import { wilson } from '../model/stats';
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
  return (
    <section id="stats-evidence" className="slab t3 reveal span-all">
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
            Switch between all parts and the same comparison without the nose to see how much face cooling changes the schedule.
          </p>
        </>
      )}

      <h3 className="ev-h">2. Hand cooling and the NWS wind chill chart</h3>
      <p className="plain-sub">
        We tuned the hand model using the published hand temperature. The nose and ears still reach
        the model’s warning point much earlier than the chart’s freezing times. We consulted the chart during
        development, so this comparison is not an independent validation.
      </p>
      <CalibrationChecks />
    </section>
  );
}

function CalibrationChecks() {
  const [showValidation, setShowValidation] = useState(false);
  const rows = useMemo(() => showValidation ? validationRows() : [], [showValidation]);
  if (!showValidation) return <button className="btn ghost small" onClick={() => setShowValidation(true)}>Run hand and face checks</button>;
  const sm = summarize(rows);
  const [lo, hi] = wilson(sm.covered, sm.n);
  return (
    <>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Condition</th><th>Part</th><th>Published</th><th>FrostCast P50 (P10–P90)</th><th>Pred / pub</th><th>In band?</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>{r.condition}<div className="muted" style={{ fontSize: 12 }}>{r.source}</div></td>
                <td>{r.part}</td>
                <td className="num">{r.published}</td>
                <td className="num">{r.predicted}</td>
                <td className="num">{r.kind === 'minutes' ? `${num(r.pred / r.pub, 2)}×` : `${r.pred - r.pub > 0 ? '+' : ''}${num(r.pred - r.pub, 1)}${THIN}°C`}</td>
                <td><span className={`chip ${r.withinBand ? 'ok' : 'warn'}`}>{r.withinBand ? 'Yes' : 'No'}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="kpis" style={{ marginTop: 12 }}>
        <div className="kpi"><div className="k">Hand error (Budidha)</div><div className="v">{sm.budidhaErrC > 0 ? '+' : ''}{num(sm.budidhaErrC, 2)}{THIN}°C</div><div className="s">typical person at 10{THIN}min, n{THIN}={THIN}15 published</div></div>
        <div className="kpi"><div className="k">NWS bias (geo. mean ratio)</div><div className="v">{num(sm.nwsGeoRatio, 2)}×</div><div className="s">&lt;1 = model warns earlier than chart</div></div>
        <div className="kpi"><div className="k">NWS mean |log₁₀ error|</div><div className="v">{num(sm.nwsMale, 3)}</div><div className="s">= typical factor {num(Math.pow(10, sm.nwsMale), 2)}× off</div></div>
        <div className="kpi"><div className="k">Inside P10–P90 band</div><div className="v">{sm.covered}/{sm.n}</div><div className="s">{pct(sm.covered / sm.n, 0)}, 95% CI {pct(lo, 0)}–{pct(hi, 0)}</div></div>
      </div>
    </>
  );
}
