import { createHandlers } from "@frostcast/api";

export const runtime = "nodejs";
const handlers = createHandlers();
export const GET = handlers.weatherHandler;
