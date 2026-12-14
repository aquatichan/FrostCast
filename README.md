# FrostCast

Forecasts, per body part, how many minutes until your hands get clumsy and until frostbite risk, then checks the forecast against your own hands with a short tap test. A screening aid. Not clinically validated. It never diagnoses.

Built for Hackstead: Winterfest (Winter Emergency Services).

## Repo layout

```
apps/vite         Vite + React PWA (forecast, stats, hand check, checker). Its own README.
apps/web          Next.js PWA (forecast, tap test, crew planner) on top of packages/api.
packages/engine   Pure TypeScript, zero dependencies. Runs in the browser (offline) and on the server.
                  Thermal model, Monte Carlo bands, estimator, tap scoring, advice catalog and checker,
                  crew planner, replayable sessions, pre-registered bench analysis.
packages/api      Server handlers on the Web Request/Response standard. Mount them in Next.js route files.
                  Advice (AI pick + checker + fixed fallback), weather proxy, forecast, crew.
docs/BACKEND.md   Contracts, assumptions, open decisions, and what has and has not been tested.
docs/CALIBRATION.md  Model vs published numbers (generated).
```

## Quick start

```bash
npm install
npm test            # backend tests (147)
npm run dev         # Vite app, http://localhost:5173   (build, preview the same way)
npm run dev:web     # Next.js app                        (build:web, start:web)
npm run typecheck
npm run calibrate   # prints the model-vs-published table
cp .env.example .env   # add ANTHROPIC_API_KEY to enable the AI advice layer (optional)
npm run eval:checker   # live checker evaluation, needs the key
```

## Use from the Next.js app

```ts
// app/api/advice/route.ts
import { createHandlers } from "@frostcast/api";
export const POST = createHandlers().adviceHandler;

// app/api/weather/route.ts
export const GET = createHandlers().weatherHandler;
```

In the browser, import the engine directly so the forecast and warnings work offline:

```ts
import { forecast, makeScenario, makeDigest, fallbackAdvice, voiceCuePlan } from "@frostcast/engine";
```

See `docs/BACKEND.md` for the full contract.

## Web app (`apps/web`)

- Next.js PWA. The forecast engine runs in the page, so forecasts, spoken warnings and the tap test work offline.
- `/api/advice`, `/api/forecast`, `/api/crew`, `/api/weather`, `/api/health` mount the handlers from `packages/api`.
- Run: `npm install`, then `npm run dev` (set `ANTHROPIC_API_KEY` in `.env.local` to enable the AI sentence; without it the built-in advice is used).
- State is stored in `localStorage` on the device only.
