import { describe, expect, it } from "vitest";
import { createWeatherHandler, crewHandler, forecastHandler, createHandlers } from "../src/index";
import { get, post, scenarioBody } from "./helpers";

describe("POST /api/forecast", () => {
  it("returns a forecast, digest and voice cues", async () => {
    const res = await forecastHandler(post("/api/forecast", scenarioBody()));
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.forecast.headline.text.length).toBeGreaterThan(5);
    expect(data.digest.allowedNumbers.length).toBeGreaterThan(0);
    expect(Array.isArray(data.voiceCues)).toBe(true);
    expect(data.forecast.parts.hands.trajectory.p50.length).toBeGreaterThan(10);
  });
  it("is deterministic for the same body", async () => {
    const a = await (await forecastHandler(post("/api/forecast", scenarioBody()))).text();
    const b = await (await forecastHandler(post("/api/forecast", scenarioBody()))).text();
    expect(a).toBe(b);
  });
  it("rejects bad input", async () => {
    expect((await forecastHandler(post("/api/forecast", { scenario: { ...scenarioBody().scenario, perfusionMultiplier: -5 } }))).status).toBe(400);
    expect((await forecastHandler(get("/api/forecast"))).status).toBe(405);
  });
});

describe("POST /api/crew", () => {
  const gear = { hands: "light", feet: "medium", ears: "light", nose: "light" };
  const segments = [{ fromMin: 0, env: { airTempC: -10, windMs: 4, wetness: 0, activity: "rest" } }];
  it("returns a plan where the weakest member sets the time", async () => {
    const res = await crewHandler(
      post("/api/crew", {
        segments,
        members: [
          { id: "a", name: "Ana", gear: { ...gear, hands: "heavy" } },
          { id: "b", name: "Ben", gear: { ...gear, hands: "bare" }, riskFactors: ["raynauds"] },
        ],
      }),
    );
    expect(res.status).toBe(200);
    const plan = (await res.json()) as any;
    expect(plan.weakest.id).toBe("b");
  });
  it("rejects empty crews and unknown risk factors", async () => {
    expect((await crewHandler(post("/api/crew", { segments, members: [] }))).status).toBe(400);
    expect((await crewHandler(post("/api/crew", { segments, members: [{ gear, riskFactors: ["magic"] }] }))).status).toBe(400);
    expect((await crewHandler(post("/api/crew", { segments: [{ fromMin: 0, env: { airTempC: -999, windMs: 1, wetness: 0, activity: "rest" } }], members: [{ id: "a", name: "A", gear }] }))).status).toBe(400);
  });
});

describe("GET /api/weather", () => {
  const upstream = (over: Record<string, unknown> = {}) =>
    (async () => new Response(JSON.stringify({ current: { time: "2026-12-07T12:00", temperature_2m: -9.4, wind_speed_10m: 6, precipitation: 0.2, ...over } }), { status: 200 })) as unknown as typeof fetch;

  it("returns temperature and body-height wind, and rounds coordinates before the upstream call", async () => {
    let calledUrl = "";
    const f = (async (u: string) => { calledUrl = u; return upstream()(u); }) as unknown as typeof fetch;
    const h = createWeatherHandler({ fetchImpl: f });
    const res = await h(get("/api/weather?lat=41.87811&lon=-87.62980"));
    expect(res.status).toBe(200);
    const w = (await res.json()) as any;
    expect(w.tempC).toBe(-9.4);
    expect(w.windBodyMs).toBeLessThan(w.wind10mMs);
    expect(w.approxLat).toBe(41.88);
    expect(calledUrl).toContain("latitude=41.88");
    expect(calledUrl).not.toContain("41.878");
  });

  it("caches by rounded location", async () => {
    let n = 0;
    const f = (async (u: string) => { n++; return upstream()(u); }) as unknown as typeof fetch;
    let t = 1000;
    const h = createWeatherHandler({ fetchImpl: f, now: () => t });
    await h(get("/api/weather?lat=41.881&lon=-87.629"));
    await h(get("/api/weather?lat=41.884&lon=-87.631"));
    expect(n).toBe(1);
    t += 11 * 60_000;
    await h(get("/api/weather?lat=41.881&lon=-87.629"));
    expect(n).toBe(2);
  });

  it("validates coordinates and handles upstream failure without leaking", async () => {
    const h = createWeatherHandler({ fetchImpl: (async () => new Response("boom", { status: 500 })) as unknown as typeof fetch });
    expect((await h(get("/api/weather"))).status).toBe(400);
    expect((await h(get("/api/weather?lat=999&lon=0"))).status).toBe(400);
    const bad = await h(get("/api/weather?lat=10&lon=10"));
    expect(bad.status).toBe(502);
    expect(await bad.text()).not.toMatch(/boom/);
    const thrower = createWeatherHandler({ fetchImpl: (async () => { throw new Error("secret-host-name"); }) as unknown as typeof fetch });
    const r2 = await thrower(get("/api/weather?lat=10&lon=10"));
    expect(r2.status).toBe(502);
    expect(await r2.text()).not.toMatch(/secret/);
  });

  it("rejects non-GET and malformed upstream data", async () => {
    const h = createWeatherHandler({ fetchImpl: upstream({ temperature_2m: "cold" }) });
    expect((await h(get("/api/weather?lat=1&lon=1"))).status).toBe(502);
    expect((await h(post("/api/weather", {}))).status).toBe(405);
  });
});

describe("createHandlers", () => {
  it("wires all handlers and a health check", async () => {
    const h = createHandlers({ advice: { llm: null } });
    expect(Object.keys(h).sort()).toEqual(["adviceHandler", "benchAnalyzeHandler", "crewHandler", "forecastHandler", "healthHandler", "sessionReplayHandler", "weatherHandler"]);
    expect(await (await h.healthHandler()).json()).toEqual({ ok: true });
  });
});

describe("POST /api/session/replay and /api/bench/analyze", () => {
  const tapRun = { plannedDurationMs: 20000, durationMs: 20000, targetsShown: 22, taps: 24, hits: 15, glovesOn: false, sameHandAsBaseline: true, baselineAgeMin: 30, highMotion: false };
  const session = () => ({
    schema: "frostcast.session.v1", engineVersion: "0.1.0", createdAt: "2026-12-12T00:00:00Z",
    scenario: scenarioBody().scenario, baselineScores: [0.8, 0.82, 0.79],
    mapping: { kind: "placeholder", refTempC: 25, slopePerC: 0.025, deadZone: 0.05, note: "x" },
    personalizationEnabled: true, runs: [{ tMin: 12, run: tapRun }],
  });
  it("replays a session deterministically", async () => {
    const h = createHandlers();
    const a = await (await h.sessionReplayHandler(post("/api/session/replay", { session: session() }))).text();
    const b = await (await h.sessionReplayHandler(post("/api/session/replay", { session: session() }))).text();
    expect(a).toBe(b);
    expect((JSON.parse(a) as any).steps).toHaveLength(1);
  });
  it("rejects a bad session", async () => {
    const h = createHandlers();
    expect((await h.sessionReplayHandler(post("/api/session/replay", { session: { schema: "nope" } }))).status).toBe(400);
  });
  it("analyzes bench rows with fixed criteria and rejects names", async () => {
    const h = createHandlers();
    const rows = ["P1", "P2", "P3", "P4"].flatMap((id) => [
      { participantId: id, condition: "warm", fingerTempC: 31, score: 1, quality: "full" },
      { participantId: id, condition: "warm_repeat", fingerTempC: 31, score: 0.99, quality: "full" },
      { participantId: id, condition: "cooled", fingerTempC: 20, score: 0.7, quality: "full" },
    ]);
    const ok = await h.benchAnalyzeHandler(post("/api/bench/analyze", { rows, criteria: { minParticipants: 1 } }));
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as any).criteria.version).toBe("DRAFT-1");
    const bad = await h.benchAnalyzeHandler(post("/api/bench/analyze", { rows: [{ ...rows[0], participantId: "Jane Smith" }] }));
    expect(bad.status).toBe(400);
  });
});

describe("withCors", () => {
  it("allows only configured origins and adds security headers", async () => {
    const { withCors } = await import("../src/index");
    const h = withCors(async () => new Response("ok"), ["https://frost.example"]);
    const yes = await h(new Request("http://x/api", { headers: { origin: "https://frost.example" } }));
    expect(yes.headers.get("access-control-allow-origin")).toBe("https://frost.example");
    expect(yes.headers.get("x-content-type-options")).toBe("nosniff");
    const no = await h(new Request("http://x/api", { headers: { origin: "https://evil.example" } }));
    expect(no.headers.get("access-control-allow-origin")).toBeNull();
    expect((await h(new Request("http://x/api", { method: "OPTIONS", headers: { origin: "https://evil.example" } }))).status).toBe(403);
  });
});
