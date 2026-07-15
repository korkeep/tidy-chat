import { errorResponse, readJsonBody } from "@/lib/db/http";
import { checkMcpStoreAccess, parseIds, setChatEnabled } from "@/lib/db/mcp-servers";

/** Sets which servers the chat page connects to. */
export async function PUT(request: Request) {
  try {
    const body = await readJsonBody(request);
    checkMcpStoreAccess();
    await setChatEnabled(parseIds(body.ids));
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
