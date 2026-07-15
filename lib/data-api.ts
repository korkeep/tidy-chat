// Browser-side wrappers for the `/api/data/*` Route Handlers (Supabase-backed).

import type { ChatMessage, ConversationMeta, StoredMessage } from "@/lib/chat";
import type { McpServer } from "@/lib/mcp/types";

export class DataApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new DataApiError(data?.error ?? `요청 실패 (${res.status})`, res.status);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

/**
 * Wraps a save function so only the latest value is sent, one request at a
 * time. `onResult` gets `null` after a success, or the error.
 */
export function latestSaver<T>(
  save: (value: T) => Promise<void>,
  onResult: (error: unknown | null) => void,
) {
  let running = false;
  let next: { value: T } | null = null;
  async function pump() {
    if (running || !next) return;
    running = true;
    const { value } = next;
    next = null;
    try {
      await save(value);
      onResult(null);
    } catch (e) {
      onResult(e);
    } finally {
      running = false;
      void pump();
    }
  }
  return (value: T) => {
    next = { value };
    void pump();
  };
}

/* ------------------------------ conversations ------------------------------ */

export function fetchConversations() {
  return request<{ conversations: ConversationMeta[]; activeId: string | null }>(
    "GET",
    "/api/data/conversations",
  );
}

export async function fetchMessages(id: string) {
  return (await request<{ messages: ChatMessage[] }>("GET", `/api/data/conversations/${id}`))
    .messages;
}

export function createConversation(conversation: ConversationMeta, messages: StoredMessage[]) {
  return request<void>("POST", "/api/data/conversations", { conversation, messages });
}

export function updateConversation(id: string, patch: { title?: string; updatedAt?: number }) {
  return request<void>("PATCH", `/api/data/conversations/${id}`, patch);
}

export function deleteConversation(id: string) {
  return request<void>("DELETE", `/api/data/conversations/${id}`);
}

export function saveMessages(
  id: string,
  change: { upserts: StoredMessage[]; deletes: string[]; updatedAt: number },
) {
  return request<void>("PUT", `/api/data/conversations/${id}/messages`, change);
}

export function saveActiveConversation(id: string | null) {
  return request<void>("PUT", "/api/data/active-conversation", { id });
}

/* ------------------------------- MCP servers ------------------------------- */

export function fetchServers() {
  return request<{ servers: McpServer[]; chatEnabled: string[] }>(
    "GET",
    "/api/data/mcp-servers",
  );
}

export function saveServers(servers: McpServer[]) {
  return request<void>("PUT", "/api/data/mcp-servers", { servers });
}

export function saveChatEnabled(ids: string[]) {
  return request<void>("PUT", "/api/data/mcp-servers/chat-enabled", { ids });
}

/* --------------------------------- import --------------------------------- */

export type ImportPayload = {
  conversations: (ConversationMeta & { messages: StoredMessage[] })[];
  activeId: string | null;
  servers?: McpServer[];
  chatEnabled?: string[];
};

export function importLocalData(payload: ImportPayload) {
  return request<{ conversations: number; servers: number | null }>(
    "POST",
    "/api/data/import",
    payload,
  );
}
