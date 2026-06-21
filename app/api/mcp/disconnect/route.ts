import { errorResponse, readJson } from "@/lib/mcp/api-guard";
import { closeSession } from "@/lib/mcp/session-manager";

/** Closes a session (stops the STDIO process / ends the HTTP session). */
export async function POST(request: Request) {
  try {
    const body = (await readJson(request)) as { sessionId?: unknown };
    if (typeof body.sessionId === "string") await closeSession(body.sessionId);
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
