import { errorResponse, parseServer, readJson } from "@/lib/mcp/api-guard";
import { openSession } from "@/lib/mcp/session-manager";
import type { ConnectResponse } from "@/lib/mcp/types";

/** Connects to an MCP server and returns a session id plus its tools/resources/prompts. */
export async function POST(request: Request) {
  try {
    const body = (await readJson(request)) as { server?: unknown };
    const result: ConnectResponse = await openSession(parseServer(body.server));
    return Response.json(result);
  } catch (e) {
    return errorResponse(e);
  }
}
