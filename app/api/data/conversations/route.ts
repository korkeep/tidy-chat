import {
  createConversation,
  listConversations,
  parseMessages,
  parseMeta,
} from "@/lib/db/conversations";
import { checkSameOrigin, errorResponse, readJsonBody } from "@/lib/db/http";

/** Sidebar list (no messages) and the last active conversation. */
export async function GET(request: Request) {
  try {
    checkSameOrigin(request);
    return Response.json(await listConversations());
  } catch (e) {
    return errorResponse(e);
  }
}

/** Creates a conversation, optionally with its first messages. */
export async function POST(request: Request) {
  try {
    const body = await readJsonBody(request);
    const meta = parseMeta(body.conversation);
    const messages = parseMessages(body.messages ?? []);
    await createConversation(meta, messages);
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
