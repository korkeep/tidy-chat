import {
  importConversations,
  parseMessages,
  parseMeta,
  setActiveConversation,
} from "@/lib/db/conversations";
import { errorResponse, HttpError, isUuid, readJsonBody } from "@/lib/db/http";
import { importServers, parseIds, parseServers } from "@/lib/db/mcp-servers";
import { inspectorEnabled } from "@/lib/mcp/api-guard";

/**
 * One-time import of what an older version kept in localStorage. Rows that
 * already exist are left alone, so sending the same data twice is harmless.
 * Servers are only imported while the MCP API is enabled; `servers: null` in
 * the response tells the browser to keep them in localStorage for later.
 */
export async function POST(request: Request) {
  try {
    const body = await readJsonBody(request);

    if (!Array.isArray(body.conversations)) {
      throw new HttpError("conversations는 배열이어야 합니다.", 400);
    }
    const conversations = body.conversations.map((raw) => {
      const c = (raw ?? {}) as Record<string, unknown>;
      return { meta: parseMeta(c), messages: parseMessages(c.messages) };
    });
    const imported = await importConversations(conversations);

    if (isUuid(body.activeId) && conversations.some((c) => c.meta.id === body.activeId)) {
      await setActiveConversation(body.activeId);
    }

    let servers: number | null = null;
    if (body.servers !== undefined && inspectorEnabled()) {
      servers = await importServers(
        parseServers(body.servers),
        parseIds(body.chatEnabled ?? []),
      );
    }

    return Response.json({ conversations: imported, servers });
  } catch (e) {
    return errorResponse(e);
  }
}
