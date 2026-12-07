import { makeScenario } from "@frostcast/engine";

export const scenarioBody = (over: Record<string, unknown> = {}) => ({
  scenario: {
    ...makeScenario({
      env: { airTempC: -8, windMs: 5, wetness: 0.3, activity: "rest" },
      gear: { hands: "light", feet: "medium", ears: "bare", nose: "bare" },
      runs: 60,
    }),
    ...over,
  },
});

export const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${url}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

export const get = (url: string) => new Request(`http://localhost${url}`, { method: "GET" });
