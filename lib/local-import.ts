// Moves data an older version kept in localStorage into Supabase, once.
// Keys are removed only after the server accepted them.

import { titleFromMessage, type ChatMessage, type StoredMessage } from "@/lib/chat";
import { importLocalData, type ImportPayload } from "@/lib/data-api";
import type { McpServer } from "@/lib/mcp/types";

const CONVERSATIONS_KEY = "tidy-chat:conversations";
const ACTIVE_KEY = "tidy-chat:active";
/** Single-conversation history from before chat rooms existed. */
const LEGACY_MESSAGES_KEY = "tidy-chat:messages";
const SERVERS_KEY = "tidy-chat:mcp-servers";
const CHAT_ENABLED_KEY = "tidy-chat:chat-mcp-enabled";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function toMessages(v: unknown): StoredMessage[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(
      (m): m is ChatMessage =>
        m &&
        typeof m === "object" &&
        typeof m.id === "string" &&
        UUID.test(m.id) &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        (m.parts === undefined || Array.isArray(m.parts)),
    )
    .map((m, position) => ({ ...m, position }));
}

function collect(): ImportPayload | null {
  const conversations: ImportPayload["conversations"] = [];

  const stored = read(CONVERSATIONS_KEY);
  if (Array.isArray(stored)) {
    for (const c of stored) {
      if (
        c &&
        typeof c === "object" &&
        typeof c.id === "string" &&
        UUID.test(c.id) &&
        typeof c.title === "string" &&
        typeof c.createdAt === "number" &&
        typeof c.updatedAt === "number"
      ) {
        conversations.push({
          id: c.id,
          title: c.title,
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
          messages: toMessages(c.messages),
        });
      }
    }
  }

  const legacy = toMessages(read(LEGACY_MESSAGES_KEY));
  if (legacy.length > 0) {
    const now = Date.now();
    conversations.push({
      id: crypto.randomUUID(),
      title: titleFromMessage(legacy.find((m) => m.role === "user")?.content ?? ""),
      createdAt: now,
      updatedAt: now,
      messages: legacy,
    });
  }

  const active = read(ACTIVE_KEY);
  const servers = read(SERVERS_KEY);
  const chatEnabled = read(CHAT_ENABLED_KEY);
  const hasServers = Array.isArray(servers) && servers.length > 0;

  const hasAnything =
    conversations.length > 0 ||
    hasServers ||
    [CONVERSATIONS_KEY, ACTIVE_KEY, LEGACY_MESSAGES_KEY, SERVERS_KEY, CHAT_ENABLED_KEY].some(
      (k) => localStorage.getItem(k) !== null,
    );
  if (!hasAnything) return null;

  return {
    conversations,
    activeId: typeof active === "string" ? active : null,
    ...(hasServers && {
      servers: (servers as McpServer[]).filter((s) => typeof s?.id === "string" && UUID.test(s.id)),
      chatEnabled: Array.isArray(chatEnabled)
        ? chatEnabled.filter((id): id is string => typeof id === "string" && UUID.test(id))
        : [],
    }),
  };
}

async function run() {
  const payload = collect();
  if (!payload) return;
  try {
    const result = await importLocalData(payload);
    for (const key of [CONVERSATIONS_KEY, ACTIVE_KEY, LEGACY_MESSAGES_KEY]) {
      localStorage.removeItem(key);
    }
    // `null`: the MCP API is off, so the servers stay here until it is on.
    if (result.servers !== null || !payload.servers) {
      localStorage.removeItem(SERVERS_KEY);
      localStorage.removeItem(CHAT_ENABLED_KEY);
    }
    console.info(
      `localStorage 데이터를 Supabase로 옮겼습니다: 대화 ${result.conversations}개, MCP 서버 ${result.servers ?? "보류"}`,
    );
  } catch (e) {
    // Keep the local copy and try again on the next visit.
    console.warn("localStorage 데이터를 Supabase로 옮기지 못했습니다.", e);
  }
}

let pending: Promise<void> | null = null;

/** Runs the import at most once per page load; every data hook awaits it first. */
export function ensureLocalImport() {
  pending ??= run();
  return pending;
}
