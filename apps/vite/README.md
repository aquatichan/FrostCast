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
| `src/ui/PlanScreen.tsx` | Plan tab: today hour by hour, and crew |
| `src/model/validation.ts` | Model vs Budidha & Kyriacou 2018 and the NWS wind chill chart |
| `src/tap/scoring.ts` | Tap game scoring and Full / Partial / Refused labels |
| `src/advice/` | Approved advice list, checker, Claude client with on-device fallback, checker test fixtures |
| `api/advice.ts` | Server call to Claude (keeps the API key off the device) |
| `public/sw.js` | Service worker: precaches the whole build so the forecast and warnings run in airplane mode |

## Features at a glance

- **Forecast:** minutes to clumsy hands and to frostbite risk for hands, feet, ears and nose, with P10–P90 bands. A low-poly body shows each part's skin temperature; drag or play the timeline to watch it cool over 2 hours.
- **Plan:** the best hour to go out in the next 24 h (hourly Open-Meteo forecast, cached for offline use), and a crew planner where the least protected person sets the turn-back time.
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

## Calibration

- Hands: tuned so a bare hand in 10 °C still air goes 29.9 → ~19.5 °C in 10 min (Budidha & Kyriacou 2018).
- Nose and ears: tuned to the NWS wind chill frostbite chart (bare face skin). Within about 2× on the checked cells.
- These are fits, not independent validation. The Settings → Validation panel shows the numbers live.

## Bench test (validation plan B)

Hand check → Saved runs → **Export runs (JSON)**. Each run stores every target and tap, so replay mode and offline analysis use the same scoring code. Fit `TAP_MAP.SLOPE` and `TAP_MAP.KNEE_C` in `src/model/estimator.ts` to the measured score drop per °C of finger cooling.
