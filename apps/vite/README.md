# FrostCast

FrostCast shows how long until your fingers, toes, ears and nose are in danger, then checks the forecast against your own hands.

Built for Hackstead: Winterfest (Dec 2026). **Screening aid, not clinically validated. It never diagnoses.**

## Run it

Install once from the repo root (npm workspaces), then run the app's scripts inside `apps/vite`:

```bash
npm install        # at the repo root
cd apps/vite
npm run dev        # http://localhost:5173  (also works from the repo root)
npm test           # model calibration, estimator, tap scoring, checker  (root: npm run test:vite)
npm run build      # static site in apps/vite/dist (PWA, works offline)  (also works from the repo root)
npm run preview    # serve the build, including /api/advice
```

AI advice is optional. To turn it on, put `ANTHROPIC_API_KEY=...` in `.env.local` (git-ignored). Without a key the app uses on-device advice, and everything else works the same.

## Deploy

`apps/vite/dist/` is a static site; on Vercel set the project's root directory to `apps/vite`. `api/advice.ts` is a Web-standard handler (`Request → Response`) that works as a Vercel edge function at `/api/advice`; set `ANTHROPIC_API_KEY` in the host's environment. To host the API somewhere else, build with `VITE_ADVICE_URL=https://…/advice`.

## What's where

| Path | What |
| --- | --- |
| `src/model/params.ts` | Body-part parameters, gear insulation, thresholds, risk factors |
| `src/model/thermal.ts` | Two-node (core + skin) heat model per body part |
| `src/model/forecast.ts` | Monte Carlo bands (middle 80% of 300 runs) |
| `src/model/estimator.ts` | Tap score → perfusion multiplier nudge. **`TAP_MAP` is a placeholder until the bench test.** |
| `src/model/stats.ts` | Quantiles (type 7), median 95% CI (order statistics), Wilson CI, Welch's test, NWS wind chill |
| `src/model/analysis.ts` | Heat balance per part and one-at-a-time sensitivity (typical person) |
| `src/model/worker.ts` | Runs the Monte Carlo in a Web Worker so sliders stay smooth |
| `src/model/plan.ts` | Minutes to each person's first warning; hour-by-hour day plan; crew turnaround (weakest member's P10) |
| `src/model/planWorker.ts`, `usePlan.ts` | Runs plans off the main thread; the day plan streams in hour by hour |
| `src/ui/LowPolyFigure.tsx` | Procedural low-poly body, flat-shaded, parts colored by forecast skin temperature |
| `src/ui/shareCard.ts` | Renders the 1080 × 1350 share image (canvas) and shares or saves it |
| `src/ui/PlanScreen.tsx` | Hourly planner, work breaks and group trips |
| `src/model/validation.ts` | Model vs Budidha & Kyriacou 2018 and the NWS wind chill chart |
| `src/tap/scoring.ts` | Tap game scoring and Full / Partial / Refused labels |
| `src/advice/` | Approved advice list, checker, Claude client with on-device fallback, checker test fixtures |
| `api/advice.ts` | Server call to Claude (keeps the API key off the device) |
| `public/sw.js` | Service worker: precaches the whole build so the forecast and warnings run in airplane mode |

## Features at a glance

- **Forecast:** minutes to clumsy hands and to frostbite risk for hands, feet, ears and nose, with P10–P90 bands. A low-poly body shows each part's skin temperature; drag or play the timeline to watch it cool over 2 hours.
- **Plan** compares up to 48 hours of Open-Meteo weather by local date. Pick Tomorrow to plan the night before. Saved hours work offline until they pass. The group planner uses the earliest warning in the group.
- **Share:** an image card with the headline, every part's times and the figure; the device's share sheet where it supports files, otherwise the image is saved and the text copied.
- **Warnings while outside:** at 10 and 5 minutes, by voice, vibration (Android) and system notification (works with the screen off; on iPhone after adding to the Home Screen). Settings has a test button.
- **Hand check, Stats, Checker:** see below.

## Statistics shown

- **Forecast times:** P10 / P25 / P50 / P75 / P90 across n = 300 simulated people, with a 95% CI on the median (Monte Carlo sampling error only). Threshold crossings are interpolated inside each 5 s step.
- **Stats tab:**
  - % of people past each threshold over time.
  - Skin temperature P10–P90 for every part.
  - Heat balance: U, h_conv, h_rad, h_evap, gear clo, initial W/m².
  - Sensitivity chart.
  - Random-input distributions.
  - Constants with sources.
- **Hand check:**
  - Score, accuracy, reaction mean ± SD, median, P90 and CV, and tap interval.
  - Fitts' throughput in bit/s, miss error in px, and a reaction-time histogram.
  - Welch's test against the baseline.
  - Expected vs observed drop for every check.
- **Checker:** confusion matrix with Wilson CIs, rejection rate by source, and which rule fired.
- **Validation:** prediction / published ratio, geometric-mean bias, mean |log₁₀ error|, and band coverage with a Wilson CI.

## Model: one engine for every front end

The physics comes from `@frostcast/engine` (`packages/engine`), the same core the API and `apps/web` use. `src/model/thermal.ts` is the adapter:

- Gear: gloves none/liner/insulated/mittens → bare/light/medium/heavy; boots sneakers/insulated/winter → light/medium/heavy; a hat covers the ears (medium), only a face mask covers the nose (light).
- Activity: standing/walking/shoveling → rest/light/heavy. Wind: 10 m forecast × 0.67 (`bodyWindFrom10m`). Wet = engine wetness 0.7.
- "I just got wet" becomes a second environment segment from that minute, which the engine supports natively.
- Each simulated person is drawn exactly as the engine's `forecast()` draws run *i* for seed 1, so the app and `/api/forecast` give the same minutes (`tests/engine.test.ts`).
- Frostbite risk = skin at 2 °C, as in the engine. Numb toes, ears and nose (10 °C) are this app's extra threshold, read off the engine's skin trace.

What this app adds on top: interpolated quantiles with a median confidence interval, the share of people past each threshold over time, sensitivity, heat balance, the day planner, crew mode and the hand-check estimator.

## Calibration

- Hands: the engine was tuned so a bare hand in 10 °C still air goes 29.9 → about 19.5 °C in 10 min (Budidha & Kyriacou 2018). Calibration, not validation.
- Nose and ears: the engine's held-out NWS check fails. It predicts frostbite risk about 5× sooner than the NWS chart (see `docs/CALIBRATION.md`). `tests/model.test.ts` keeps this as an expected failure so it stays visible. The app errs early for face skin.

## Evidence and the work/warm-up planner

**Feature: "Working outside for 4 hours" (Plan tab).** It simulates the whole shift (work outside, 10 min in a 20 °C room, repeat) on the shared engine for 64 simulated people. It reports:

- the longest work period that keeps the typical worker warning-free, and a stricter one that also covers the 1 in 10 who cool fastest
- which body part sets the limit, and what gear would help
- whether a 10-minute break is long enough for the hands to rewarm (model inference)
- the ACGIH guideline for the same air temperature and wind

Breaks are part of the physics: if hands haven't rewarmed, the next stint starts colder.

**Finding: the model against ACGIH (Stats → Evidence, `tests/shift.test.ts`).** The ACGIH 4-hour work/warm-up schedule (moderate to heavy work) is transcribed from [UMD ESSR's adaptation of the ACGIH 2012 TLVs](https://essr.umd.edu/sites/default/files/2025-01/ACGIHModerateToHeavyWork.pdf). The model was never tuned to it. For a well-dressed worker doing heavy work, judged on frostbite risk for the typical worker:

| | Agrees with ACGIH | Model stricter | Model more lenient |
|---|---|---|---|
| Still air (11 rows) | 9 | | |
| With wind, all parts (44 cells) | 25 | 19 | 0 |
| With wind, nose left out (44 cells) | 17 | 0 | 27 |

- In still air the model reproduces the coldest rows exactly: 55 vs 55 min at −30 to −34 °F, and 40 vs 40 min at −35 to −39 °F.
- Every cell where the model is stricter comes from the nose.
- The NWS wind chill chart, a separate held-out source, shows the same nose and ear over-caution (about 5×, `docs/CALIBRATION.md`).
- Two independent references therefore point at one fix: the engine's nose cools too fast in wind.

Matching rules: ratio within ×1.5; ACGIH "120 min, 1 break" (normal breaks) matches 120+ min; "stop" matches ≤ 10 min.

**Other anchors.**

- Hand cooling: Budidha & Kyriacou 2018 report 19.5 °C after 10 min; the engine median is 19.9 °C. This point was used for calibration.
- Clumsy hands at 15 °C finger skin: [Heus, Daanen & Havenith 1995, Applied Ergonomics 26:5–13](https://repository.tno.nl/SingleDoc?docId=8413).
- Frostbite risk at 2 °C skin and freezing at −0.55 °C: Handford et al. 2014.

## Bench test (validation plan B)

Hand check → Saved runs → **Export runs (JSON)**. Each run stores every target and tap, so replay mode and offline analysis use the same scoring code. Fit `TAP_MAP.SLOPE` and `TAP_MAP.KNEE_C` in `src/model/estimator.ts` to the measured score drop per °C of finger cooling.
