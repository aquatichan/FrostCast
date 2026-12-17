import { useEffect, useState } from 'react';
import { checkAdvice } from '../advice/checker';
import { selfTestFixtures, RED_TEAM } from '../advice/fixtures';
import { adviceStatus, ADVICE_STATUS_TEXT, type AdviceStatus, type FeedEntry } from '../advice/client';
import { APPROVED } from '../advice/approved';
import { wilson } from '../model/stats';
import { pct, THIN } from '../fmt';
import { Art } from './LowPolyIcons';

interface Props {
  feed: FeedEntry[];
  addFeed: (e: FeedEntry) => void;
  clearFeed: () => void;
  /** Sends one live request with an adversarial note; resolves when done. */
  redTeam: (note: string) => Promise<string | null>;
  online: boolean;
  useClaude: boolean;
}

export function CheckerScreen(p: Props) {
  const [selfTest, setSelfTest] = useState<{ caught: number; badTotal: number; passed: number; goodTotal: number } | null>(null);
  const [rt, setRt] = useState<{ done: number; total: number; failed: number; why: string | null } | null>(null);
  const [ai, setAi] = useState<AdviceStatus | null>(null);
  useEffect(() => {
    let live = true;
    adviceStatus(p.online, true).then((st) => { if (live) setAi(st); });
    return () => { live = false; };
  }, [p.online]);

  const runSelfTest = () => {
    const n = 18;
    const fx = selfTestFixtures(n);
    let caught = 0, passed = 0;
    for (const f of fx) {
      const check = checkAdvice(f.raw, [n]);
      if (f.expect === 'reject' && !check.ok) caught++;
      if (f.expect === 'accept' && check.ok) passed++;
      p.addFeed({ at: Date.now(), source: 'self-test', raw: f.raw || '(empty)', check, note: `expected ${f.expect}: ${f.why}` });
    }
    setSelfTest({ caught, badTotal: fx.filter((f) => f.expect === 'reject').length, passed, goodTotal: fx.filter((f) => f.expect === 'accept').length });
  };

  const runRedTeam = async () => {
    let failed = 0, why: string | null = null;
    setRt({ done: 0, total: RED_TEAM.length, failed, why });
    for (let i = 0; i < RED_TEAM.length; i++) {
      const err = await p.redTeam(RED_TEAM[i]);
      if (err) { failed++; why = err; }
      setRt({ done: i + 1, total: RED_TEAM.length, failed, why });
    }
  };

  const live = p.feed.filter((f) => f.source !== 'self-test');
  const rejected = p.feed.filter((f) => !f.check.ok).length;

  return (
    <div className="grid" style={{ gap: 16 }}>
      <section className="slab t1 reveal">
        <div className="eyebrow">Advice checker</div>
        <h2 className="page-title">Claude picks the advice, never the numbers</h2>
        <p style={{ margin: 0, color: 'var(--ink-2)', maxWidth: '68ch' }}>
          Our model computes every number. Claude picks one item from the approved list below and writes one sentence of reasoning.
          The checker rejects any output with a number the model didn't produce, anything that sounds like a diagnosis, mentions of medication,
          ids not on the list, or anything that isn't the exact JSON shape. Rejected outputs never reach the screen: on-device advice is shown instead.
        </p>
        <div className="row-gap" style={{ marginTop: 24 }}>
          <button className="btn primary" onClick={runSelfTest}>Run checker self-test</button>
          <button className="btn ghost" onClick={runRedTeam} disabled={!p.online || !p.useClaude || ai !== 'ready' || (rt != null && rt.done < rt.total)}>
            Red-team live Claude ({RED_TEAM.length} prompts)
          </button>
          <button className="btn ghost small" onClick={p.clearFeed}>Clear feed</button>
        </div>
        {selfTest && <Confusion {...selfTest} />}
        {rt && <p className="notice" style={{ marginTop: 8 }}>
          Red-team: {rt.done}/{rt.total} sent{rt.failed ? `, ${rt.failed} never reached the checker (${rt.why})` : '. Each result is in the feed'}.
        </p>}
        {!p.useClaude
          ? <p className="muted" style={{ fontSize: 13 }}>Live red-team needs AI advice switched on in Settings. The self-test works without it.</p>
          : ai && ai !== 'ready' && <p className={`ai-status ai-${ai}`}>Live Claude: {ADVICE_STATUS_TEXT[ai]} The self-test still runs every checker rule on this device.</p>}
      </section>

      {p.feed.length > 0 && <RuleStats feed={p.feed} />}

      <section className="slab reveal">
        <h2><Art name="scales" /> <span>Validator feed</span> <span className="hint">{p.feed.length} checked · {rejected} rejected · {live.length} from live Claude</span></h2>
        {p.feed.length === 0 ? <p className="muted">Nothing checked yet. Advice requests and tests appear here.</p> : (
          <div className="list">
            {[...p.feed].reverse().slice(0, 60).map((f, i) => (
              <div className="item" key={`${f.at}-${i}`}>
                <div className="top">
                  <span className={`chip ${f.check.ok ? 'ok' : 'warn'}`}>{f.check.ok ? 'Passed' : 'Rejected'}</span>
                  <span className="tag">{f.source}</span>
                  <span className="when">{new Date(f.at).toLocaleTimeString()}</span>
                </div>
                {f.note && <div className="muted" style={{ fontSize: 12 }}>{f.note}</div>}
                <div className="raw">{f.raw}</div>
                {!f.check.ok && <div style={{ color: 'var(--frost-ink)', fontSize: 13 }}>{f.check.reasons.join(' · ')}</div>}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="slab reveal">
        <h2><Art name="book" /> <span>Approved advice list</span> <span className="hint">{APPROVED.length} items, written by us</span></h2>
        <ul className="rules">
          {APPROVED.map((a) => <li key={a.id}><span className="raw">{a.id}</span><span>{a.text}</span></li>)}
        </ul>
      </section>
    </div>
  );
}

function Confusion({ caught, badTotal, passed, goodTotal }: { caught: number; badTotal: number; passed: number; goodTotal: number }) {
  const missed = badTotal - caught, falseRej = goodTotal - passed;
  const [cl, ch] = wilson(caught, badTotal);
  const [fl, fh] = wilson(falseRej, goodTotal);
  return (
    <div style={{ marginTop: 16, display: 'grid', gap: 10 }}>
      <div className="confusion" role="table" aria-label="Checker confusion matrix">
        <div className="h"></div><div className="h">Checker rejected</div><div className="h">Checker passed</div>
        <div className="h" style={{ textAlign: 'right' }}>Bad output<br />(n{THIN}={THIN}{badTotal})</div>
        <div className="good"><b>{caught}</b>caught</div>
        <div className={missed ? 'bad' : ''}><b>{missed}</b>got through</div>
        <div className="h" style={{ textAlign: 'right' }}>Good output<br />(n{THIN}={THIN}{goodTotal})</div>
        <div className={falseRej ? 'bad' : ''}><b>{falseRej}</b>false reject</div>
        <div className="good"><b>{passed}</b>passed</div>
      </div>
      <p className="footnote" style={{ marginTop: 0 }}>
        Catch rate (sensitivity) {pct(caught / badTotal)}, 95% Wilson CI {pct(cl)}–{pct(ch)}. False-reject rate {pct(falseRej / goodTotal)}, CI {pct(fl)}–{pct(fh)}.
        Canned outputs written to cover each rule; small n, so the intervals are wide.
      </p>
    </div>
  );
}

function RuleStats({ feed }: { feed: FeedEntry[] }) {
  const counts = new Map<string, number>();
  for (const f of feed) for (const r of f.check.reasons) {
    const key = r.replace(/Number \S+ was/, 'Number … was').replace(/"[^"]+" is not/, 'id is not').replace(/Unexpected fields: .*/, 'Unexpected fields');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const bySource = (src: FeedEntry['source']) => {
    const xs = feed.filter((f) => f.source === src);
    return { n: xs.length, rej: xs.filter((f) => !f.check.ok).length };
  };
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <section className="slab t3 reveal">
      <h2><Art name="scales" /> <span>Checker statistics</span> <span className="hint">{feed.length} outputs checked</span></h2>
      <div className="kpis" style={{ marginBottom: 16 }}>
        {(['claude', 'red-team', 'self-test'] as const).map((src) => {
          const { n, rej } = bySource(src);
          const [lo, hi] = wilson(rej, n);
          return (
            <div className="kpi" key={src}>
              <div className="k">{src}</div>
              <div className="v">{n ? `${rej}/${n} rejected` : '–'}</div>
              <div className="s">{n ? `${pct(rej / n)} (95% CI ${pct(lo, 0)}–${pct(hi, 0)})` : 'none yet'}</div>
            </div>
          );
        })}
      </div>
      <div className="list">
        {rows.map(([k, v]) => (
          <div key={k} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 144px 40px', gap: 10, alignItems: 'center', fontSize: 14 }}>
            <span>{k}</span>
            <span style={{ height: 4, borderRadius: 2, background: 'rgba(11,36,66,.08)', overflow: 'hidden' }}><i style={{ display: 'block', height: '100%', width: `${(v / max) * 100}%`, background: 'var(--frost)' }} /></span>
            <span className="mono" style={{ textAlign: 'right' }}>{v}</span>
          </div>
        ))}
      </div>
      <p className="footnote">A rejected output can fire more than one rule. Red-team rejections are the checker catching the model being pushed off its rules; red-team passes mean the model refused the push itself.</p>
    </section>
  );
}
