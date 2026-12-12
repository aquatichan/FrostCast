# FrostCast backend

Owner: backend. Consumers: the Next.js app (B). Not clinically validated. Screening aid, never a diagnosis.

## Design rules

- **The model computes every number.** The AI only picks advice IDs from an approved list and writes one checked sentence.
- **No warning waits on a network call.** The engine, thresholds, fallback advice and voice cues are plain TypeScript with no dependencies. Import them in the page and cache the app with the service worker. Only the AI sentence and live weather need the network.
- **Never a "safe" state.** Headlines never say safe, fine or no risk, even when nothing is reached. Tests enforce this.
- **Conservative rounding.** Displayed minutes are rounded DOWN. The headline is the earliest p10 across clumsy hands and frostbite risk.
- **Deterministic.** Same scenario and seed give identical output on the client and the server. This powers replay mode.

## Engine (`@frostcast/engine`)

| What | Function |
|---|---|
| Build inputs | `makeScenario({ env, gear, riskFactors?, perfusionMultiplier?, seed?, runs?, horizonMin? })`. Use `runs: 100` while a slider is dragged, 200 when released. A 200-run forecast takes a few hundred ms. |
| Forecast | `forecast(scenario)` returns per-part bands (`clumsy` for hands only, `frostbiteRisk`, `freezing`), per-minute skin-temperature trajectories (p10, p50, p90) and a `headline`. A `null` band value means not reached within the horizon. |
| Display | `displayBand`, `formatBand`, `makeDigest(forecast, scenario)`. The digest is the only source of numbers the AI may cite. |
| Advice (offline) | `fallbackAdvice(digest)`, `fallbackSummary(digest)`, `voiceCuePlan(headlineMin, partLabel)` (cues at 10 and 5 minutes before, and at the headline time). |
| Tap test | `classifyTapRun(run)` returns `full`, `partial` or `refused` with reasons. `tapScore`, `baselineScore`, `dropFraction`. |
| Personalization | `initialEstimator()`, `updateEstimator(state, { tMin, quality, dropFraction }, handGear, segments, mapping)`. Feed `state.multiplier` back as `perfusionMultiplier`. `state.history` is what the validator and replay panels display. |
| Crew | `planCrew(members, segments)`: weakest member sets the turnaround time. |
| Sessions | `replaySession(record)` and `parseSession(json)`. Store `SessionRecord` locally (IndexedDB). No names, no location. |
| Bench test | `analyzeBench(rows, criteria)` and `benchMarkdown(result)`. |

Environment: `windMs` is wind at the body. `bodyWindFrom10m()` converts forecast wind (10 m) using an assumed factor of 0.67 (assumption, verify).

## HTTP (`@frostcast/api`)

All handlers take a `Request` and return a `Response`. Errors are `{ "error": string }` with 400, 405, 413 or 502; internals are never echoed.

- **POST `/api/advice`** body `{ scenario }`. Returns `{ headline, summary, advice: [{id,text}], reasoning | null, source: "llm" | "fallback", validator: { accepted, fallbackReason, rejections: [{code,detail}], rejectedExcerpt } }`. The server recomputes the forecast from the scenario, so the checker's allowed numbers always match what the engine produces. Required advice (for example `move_indoors` when the headline is 15 minutes or less) is always included and listed first. Show `validator` in the validator-feed panel. Per-client rate limit: 20 per minute (in memory). Timeout: 4 s, then fallback.
- **POST `/api/forecast`** body `{ scenario }`. Same engine, for non-browser callers.
- **POST `/api/crew`** body `{ members: [{ id, name, gear, riskFactors?, perfusionMultiplier? }], segments, seed? }`.
- **GET `/api/weather?lat=&lon=`**. Coordinates are rounded to 2 decimals before the upstream call and never stored. 10 minute cache. Returns `tempC`, `wind10mMs`, `windBodyMs`, `precipitationMm`.

## Pre-registration (do this before collecting any bench data)

1. `BENCH_CRITERIA` in `packages/engine/src/bench.ts` is frozen at version 1.0. Review it with the team; any change must bump the version and be committed before data collection.
2. The commit that froze it is the proof that the criteria came first.
3. Collect rows: warm baseline, warm repeat (measures practice effect), cooled, rewarmed. Use participant codes (P1, P2). Do not commit raw rows (`bench-data/` is gitignored). Parent or guardian consent, mild cooling only, stop rules.
4. Run `analyzeBench`. If it fails, `enablePersonalization` is false: pass `initialEstimator(false)`, ship personalization as off, and report the negative result. If it passes, use `result.mapping` instead of `PLACEHOLDER_MAPPING`.

## What is NOT verified

- **The tap-to-finger-temperature mapping is a placeholder** (`PLACEHOLDER_MAPPING`). Nothing about personalization is evidence until the bench test replaces it.
- **Held-out NWS check fails for nose and ears** (see `docs/CALIBRATION.md`). Hands were calibrated to one point and not validated.
- **Open-Meteo and Anthropic calls have not been run live.** The sandbox could not reach Open-Meteo, and no API key was available. Both are covered by mock-fetch tests only. Run one live call of each and `npm run eval:checker` before the demo. The unit tests prove the checker catches 50 hand-written bad outputs, not how the live model behaves.
- **Risk-factor effect sizes, glove and boot insulation values, and the wind conversion are assumptions**, not published numbers. Ears and nose were scanned against one NWS cell, so that check is not fully blind.
- Model API name defaults to `claude-haiku-5-5`; override with `FROSTCAST_MODEL`.
- The fixed-window rate limiter is per server instance (fine for a demo, not for scale).

## Open decisions for the team

1. **Ears and nose are far more cautious than the NWS chart** (about 5 minutes vs 30). Options: (a) keep, and say plainly that the app warns early because ears and nose are thin and the chart models cheek skin; (b) re-derive ear and nose thermal mass from tissue depth, not from the chart, and rerun the check; (c) drop the NWS row from the validation table and use another source. Pick one before the video.
2. **Frostbite threshold:** the app uses 2 C skin temperature (the earliest reported injury). Using freezing (-0.55 C) would give later, less cautious times. Current choice favors early warning.
3. **Clumsy-hands threshold of 15 C** comes from the Heus 1995 review as cited in the brief (abstract only). Confirm before quoting.
4. **Feet have no clumsy threshold**, because none was sourced. Feet show frostbite risk only.

## Added endpoints and hardening

- **POST `/api/session/replay`** body `{ session }` (schema `frostcast.session.v1`, 80 KB limit). Returns every tap run's quality, estimator update and new headline, recomputed deterministically.
- **POST `/api/bench/analyze`** body `{ rows }` (200 KB, 2000 rows). Uses the fixed `BENCH_CRITERIA`; a request cannot override them, so criteria cannot be changed after seeing data. Participant ids must be short codes (letters, digits, `_`, `-`), so names are rejected. Nothing is stored.
- **CORS and headers:** `withCors` allows only origins listed in `FROSTCAST_ALLOWED_ORIGINS` (comma separated). With none set, cross-origin browser calls are refused. It also sets `nosniff` and `no-referrer`.
- The machine-readable contract is in `docs/openapi.json`.

## Still open (needs a person, not code)

- `BENCH_CRITERIA` is frozen as version 1.0 (committed 2026-12-12, before any bench data). The threshold values were chosen by me, not by the team. Change them only BEFORE collecting data, and then bump the version; the tripwire test in `bench.test.ts` fails on any edit.
- The extra NWS chart cells and the Danielsson dry versus wet rows are not in the calibration table. The NWS page available to me has only the formula and one example, so I did not invent cells.
- Open-Meteo: one live call through the weather handler succeeded on 2026-12-12 (Houston, 200). No live Anthropic call has run; `npm run eval:checker` needs `ANTHROPIC_API_KEY`.
