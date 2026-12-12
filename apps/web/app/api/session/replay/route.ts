import { createHandlers, withCors } from "@frostcast/api";

export const runtime = "nodejs";
const handlers = createHandlers();
export const POST = withCors(handlers.sessionReplayHandler);
export const OPTIONS = withCors(async () => new Response(null, { status: 204 }));
