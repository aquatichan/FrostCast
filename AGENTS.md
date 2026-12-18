# AGENTS.md: handoff for FrostCast

FrostCast is a cold-weather safety app for the Hackstead Winterfest hackathon (theme: winter emergency services). It forecasts how long until a person's hands, nose, ears and feet get clumsy or reach frostbite risk, and gives plain-language advice. **Deadline: 2026-12-20, 4 PM CST.** The demo must work from a link and offline.

## Commands

Run everything from the repo root unless noted.

- `npm run dev` starts the Vite app (http://localhost:5173). The advice API is mounted at `/api/advice` by `apps/vite/vite.config.ts`.
- `npm run build` typechecks and builds `apps/vite` into `apps/vite/dist`.
- `npm test` runs all root tests (about 147). `npm run test:vite` runs only the app's tests (96 passing, 1 expected failure).
- `npm run typecheck` checks engine, api and web packages. In `apps/vite`, `npx tsc --noEmit` is the check.
- Previewing for screenshots: `cd apps/vite && npx vite preview --port 4317 --strictPort`. Stop it by port, not by a pid file that may be stale.
- Do not run `sudo` or anything needing an admin password. The user cannot run those.

## Deployment

- Vercel project `frostcast`, production at https://frostcast-snowy.vercel.app. GitHub-connected: pushes to `main` deploy.
- Root `vercel.json` builds `apps/vite` and serves `apps/vite/dist`. The advice function lives in `api/advice.ts` at the repo root, because Vercel only deploys functions from the root `api/` folder.
- The live site needs `ANTHROPIC_API_KEY` set in Vercel (Settings → Environment Variables). Without it the app works and says AI advice is not set up.
- Deployment Protection must be off, or judges see a Vercel login page. The user does this in the dashboard; it cannot be done from the CLI or API.
- Git: work on `feat/vite-app`, push to both `feat/vite-app` and `main`. Only commit or push when the user asks.

## Design rules (keep these)

- **Plain language on every main screen.** No jargon such as P10, CI, Monte Carlo or heat-transfer terms on Forecast or Plan. Put model detail behind "Show the numbers", "More", or the Stats tab.
- **One answer first.** Each screen opens with the single most useful sentence, then the detail.
- **Three card tiers, all on the same ice photo** (`public/ice.jpg`):
  - `slab t1`: the answer (hero, "Before you go", "What to do now"). Densest frost, deepest shadow, largest type.
  - `slab` (default): working panels.
  - `slab t3`: reference and fallback (phone card, first aid, Evidence, About). Flat, no shadow, smaller type.
  - Do not make every card the same frosted glass.
- **Low-poly art for every diagram and section title.** Use `src/ui/LowPolyIcons.tsx` (`Art`, `PartArt`, `VerdictGem`). Same flat-shaded triangle style as the body figure. Hands, feet, ears and nose use the part colors from `PART_COLOR`.
- **Color meaning:** frostbite-red only for danger. Glacier blue for clumsy hands and neutral emphasis. Green (`--ok`) only for "good to go".
- **Mobile first.** Check every change at 390px wide. The tab bar labels must stay on one line.
- **No emoji as icons.** Use the existing `Icon` set in `src/ui/bits.tsx` or the low-poly art.

## Model rules (do not break these)

- **The engine is shared and calibrated.** The thermal model lives in `packages/engine`. The app adapts it in `apps/vite/src/model/thermal.ts`. Do not change thresholds (`PART_SPECS`, `FROSTBITE_C`, `FREEZE_C`) or engine constants without a calibration note in `docs/CALIBRATION.md`.
- **Claude never produces numbers.** It picks one advice ID from the approved list and writes one sentence. Every number in its sentence must appear in the forecast summary. The checker in `apps/vite/src/advice/checker.ts` rejects anything else. The on-device advice always works without it.
- **Warnings never depend on the network or on Claude.** They run from the on-device model.
- **Known gap:** the nose frostbite check against the NWS wind-chill chart is marked as an expected failure (`it.fails`) in `apps/vite/tests/model.test.ts`. That is a documented engine gap, not a bug to hide.
- **Not validated for children, pets, or medical use.** Keep the disclaimer on the advice card. Never add kid or pet modes without a new calibration.
- The app never diagnoses. Never say someone has frostbite or hypothermia.

## Architecture (where things live)

- `apps/vite/src/App.tsx`: state, tabs, the status strip under the logo, weather loading, tap-test flow.
- `apps/vite/src/store.ts`: persisted app state and defaults.
- `apps/vite/src/services.ts`: weather (Open-Meteo forecast and place search), location, share, voice, notifications, units.
- `apps/vite/src/model/forecast.ts`: runs the engine for the next 4 hours and builds bands (P10/P50/P90) per part.
- `apps/vite/src/model/trip.ts`: "Before you go" verdict and one-tap gear fixes.
- `apps/vite/src/model/shift.ts`: 4-hour work and warm-up planner, ACGIH comparison.
- `apps/vite/src/model/phone.ts`: phone battery guidance from air temperature. This is guidance, not a measurement.
- `apps/vite/src/model/analysis.ts`: heat balance and one-at-a-time sensitivity.
- `apps/vite/src/advice/`: approved advice list, checker, client (calls `/api/advice`, falls back to on-device).
- `apps/vite/src/ui/`: one file per screen (`ForecastScreen`, `PlanScreen`, `StatsScreen`, `HandCheck`, `CheckerScreen`, `SettingsScreen`) plus `TripCard`, `EmergencySection` (local bar, phone card, first aid), `ShiftSection`, `EvidenceSection`, `LowPolyIcons`, `chart.tsx`.
- `api/advice.ts`: the Vercel edge function. Same-origin only, rate-limited, returns codes such as `no_key`, `rate_limited`, `timeout`.
- `packages/engine`: the shared thermal engine, used by the app and the API.
- `packages/api`: API handlers for the Next.js app (`apps/web`). Not used by the Vite app.

## Current state (2026-12-17)

Done and deployed:
- Forecast: place search and "Use my local weather", "Before you go" trip card with verdict and one-tap gear fixes and countdown, headline, "What to do now", body map, timings, finger chart, phone and first-aid cards. Secondary content folds into "More" on phones.
- Plan: hour-by-hour (needs weather), 4-hour work/warm-up planner, group turn-back times.
- Stats: dot grids, cooling charts, what-would-change-it-most, Evidence, collapsed model internals.
- Hand check, Checker (self-test and red-team), Settings (AI status).
- Status strip under the logo on every tab.

Next, in this order:
1. **Two consumer features:** a "bring-a-friend" share (one tap sends the current verdict and the time to be back), and a gear checklist before going out (saved on device).
2. **48-hour night-before planner:** reuse the Plan tab's hour-by-hour machinery on the cached 48-hour forecast. Do not build 5 days.
3. **Shift planner relabel:** "Working outside for 4 hours" becomes plainer for snow clearers and drivers. Small copy change only.
4. **Duplication pass:** one place per fact. Known repeats: the finger chart on Forecast and Stats, "Show the numbers" versus Stats tables, the trip verdict versus the headline, the status strip versus the weather box, Evidence versus "Model internals".
5. **Demo video** (3–5 minutes) and the written description. The description must say what was built, what tools were used, and what the team wrote, including that the thermal engine came from a teammate and that Claude only picks advice.

Cut, not for this deadline: kid and pet mode, car-cabin cooling, wind-chill alerts for saved places, 5-day forecasts.

## Working style

- Keep changes small and tested. Run typecheck and tests before each commit.
- Check screenshots at 390px and 1280px. Look for overflow and overlapping text.
- Report what was verified and what was not. The live Vercel site cannot be opened from the build machine, so verify it on a phone.
