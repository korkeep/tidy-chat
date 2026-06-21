import { errorResponse, readJson } from "@/lib/mcp/api-guard";
import { callSession, SessionError } from "@/lib/mcp/session-manager";
import { CALL_METHODS, type CallMethod } from "@/lib/mcp/types";

type Body = { sessionId?: unknown; method?: unknown; params?: unknown; callId?: unknown };

/**
 * Sends one request on an open session (see CALL_METHODS). Aborting the fetch
 * cancels the MCP request: the SDK sends `notifications/cancelled` on STDIO or
 * closes the response stream on Streamable HTTP.
 */
export async function POST(request: Request) {
  try {
    const body = (await readJson(request)) as Body;
    if (typeof body.sessionId !== "string") {
      throw new SessionError("sessionId가 필요합니다.", 400);
    }
    if (!CALL_METHODS.includes(body.method as CallMethod)) {
      throw new SessionError(`지원하지 않는 메서드입니다: ${String(body.method)}`, 400);
    }
    const params =
      body.params && typeof body.params === "object"
        ? (body.params as Record<string, unknown>)
        : {};
    const result = await callSession(body.sessionId, body.method as CallMethod, params, {
      signal: request.signal,
      callId: typeof body.callId === "string" ? body.callId : undefined,
    });
    return Response.json({ result });
  } catch (e) {
    return errorResponse(e);
  }
}
