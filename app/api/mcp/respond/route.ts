import { errorResponse, readJson } from "@/lib/mcp/api-guard";
import { respondToServerRequest, SessionError } from "@/lib/mcp/session-manager";

type Body = { sessionId?: unknown; requestId?: unknown; result?: unknown };

/**
 * Answers a server → client request (elicitation/create, sampling/createMessage)
 * that the browser showed to a person. `result: { error }` rejects it.
 */
export async function POST(request: Request) {
  try {
    const body = (await readJson(request)) as Body;
    if (typeof body.sessionId !== "string" || typeof body.requestId !== "string") {
      throw new SessionError("sessionId와 requestId가 필요합니다.", 400);
    }
    respondToServerRequest(body.sessionId, body.requestId, body.result);
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
