import { checkSameOrigin, errorResponse, readJsonBody } from "@/lib/db/http";
import {
  checkMcpStoreAccess,
  listServers,
  parseServers,
  replaceServers,
} from "@/lib/db/mcp-servers";

/** Saved MCP server configs and which of them the chat uses. */
export async function GET(request: Request) {
  try {
    checkSameOrigin(request);
    checkMcpStoreAccess();
    return Response.json(await listServers());
  } catch (e) {
    return errorResponse(e);
  }
}

/** Replaces the saved list (the Inspector always sends all of it). */
export async function PUT(request: Request) {
  try {
    const body = await readJsonBody(request);
    checkMcpStoreAccess();
    await replaceServers(parseServers(body.servers));
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
