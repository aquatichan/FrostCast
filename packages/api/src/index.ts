import { forecastHandler } from "./handlers/forecast";
import { crewHandler } from "./handlers/crew";
import { createAdviceHandler, type AdviceDeps } from "./handlers/advice";
import { createWeatherHandler, type WeatherDeps } from "./handlers/weather";
import { llmFromEnv } from "./llm";
import { json } from "./http";

export * from "./http";
export * from "./llm";
export * from "./ratelimit";
export * from "./validate";
export * from "./handlers/forecast";
export * from "./handlers/crew";
export * from "./handlers/advice";
export * from "./handlers/weather";

/** Handlers wired from environment variables. Mount each in a Next.js route file, for example `export const POST = adviceHandler;`. */
export function createHandlers(deps: { advice?: Partial<AdviceDeps>; weather?: WeatherDeps } = {}) {
  return {
    forecastHandler,
    crewHandler,
    adviceHandler: createAdviceHandler({ llm: llmFromEnv(), ...deps.advice }),
    weatherHandler: createWeatherHandler(deps.weather),
    healthHandler: async () => json({ ok: true }),
  };
}
