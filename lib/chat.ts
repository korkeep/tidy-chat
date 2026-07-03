export type ChatRole = "user" | "assistant";

export type ToolCallStatus = "running" | "success" | "error";

/** One MCP tool call the model made while writing an assistant message. */
export type ToolCall = {
  id: string;
  serverName: string;
  toolName: string;
  args: Record<string, unknown>;
  status: ToolCallStatus;
  /** `CallToolResult`, trimmed for display and storage. */
  result?: unknown;
  error?: string;
  durationMs?: number;
};

/** Assistant output in order: text interleaved with tool calls. */
export type MessagePart =
  | { type: "text"; text: string }
  | { type: "tool"; call: ToolCall };

export type ChatMessage = {
  id: string;
  role: ChatRole;
  /** All text of the message; what is sent back to the model as history. */
  content: string;
  /** Present when the message used tools; `content` still holds its text. */
  parts?: MessagePart[];
};

/** Connected MCP server whose tools the model may call during a reply. */
export type ChatMcpServer = { sessionId: string; serverName: string };

/** Body of `POST /api/chat`. */
export type ChatRequest = {
  messages: Pick<ChatMessage, "role" | "content">[];
  mcpServers?: ChatMcpServer[];
};

/** One line of the NDJSON stream returned by `POST /api/chat`. */
export type ChatStreamEvent =
  | { type: "text"; text: string }
  | {
      type: "tool_call";
      id: string;
      serverName: string;
      toolName: string;
      args: Record<string, unknown>;
    }
  | {
      type: "tool_result";
      id: string;
      ok: boolean;
      result?: unknown;
      error?: string;
      durationMs: number;
    }
  | { type: "error"; message: string };

export type Conversation = {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
};

export const CONVERSATIONS_STORAGE_KEY = "tidy-chat:conversations";
export const ACTIVE_CONVERSATION_STORAGE_KEY = "tidy-chat:active";
/** Single-conversation history from before chat rooms existed. */
export const LEGACY_MESSAGES_STORAGE_KEY = "tidy-chat:messages";

const TITLE_MAX_LENGTH = 30;

export function titleFromMessage(content: string) {
  const line = content.trim().split("\n")[0].replace(/\s+/g, " ");
  return line.length > TITLE_MAX_LENGTH
    ? `${line.slice(0, TITLE_MAX_LENGTH)}…`
    : line || "새 채팅";
}

function isMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== "object") return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.id === "string" &&
    (m.role === "user" || m.role === "assistant") &&
    typeof m.content === "string" &&
    (m.parts === undefined || Array.isArray(m.parts))
  );
}

function isConversation(value: unknown): value is Conversation {
  if (!value || typeof value !== "object") return false;
  const c = value as Record<string, unknown>;
  return (
    typeof c.id === "string" &&
    typeof c.title === "string" &&
    typeof c.createdAt === "number" &&
    typeof c.updatedAt === "number" &&
    Array.isArray(c.messages) &&
    c.messages.every(isMessage)
  );
}

function readJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** Reads saved conversations, migrating the legacy single-chat history once. */
export function loadConversations(): {
  conversations: Conversation[];
  activeId: string | null;
} {
  const stored = readJson(CONVERSATIONS_STORAGE_KEY);
  let conversations = Array.isArray(stored) ? stored.filter(isConversation) : [];

  const legacy = readJson(LEGACY_MESSAGES_STORAGE_KEY);
  if (Array.isArray(legacy)) {
    const messages = legacy.filter(isMessage);
    if (messages.length > 0) {
      const firstUser = messages.find((m) => m.role === "user");
      const now = Date.now();
      conversations = [
        {
          id: crypto.randomUUID(),
          title: titleFromMessage(firstUser?.content ?? ""),
          messages,
          createdAt: now,
          updatedAt: now,
        },
        ...conversations,
      ];
      // Persist before removing the legacy key so a second load cannot lose it.
      localStorage.setItem(
        CONVERSATIONS_STORAGE_KEY,
        JSON.stringify(conversations),
      );
    }
    localStorage.removeItem(LEGACY_MESSAGES_STORAGE_KEY);
  }

  const active = readJson(ACTIVE_CONVERSATION_STORAGE_KEY);
  const activeId =
    typeof active === "string" && conversations.some((c) => c.id === active)
      ? active
      : (conversations[0]?.id ?? null);

  return { conversations, activeId };
}

export function saveConversations(
  conversations: Conversation[],
  activeId: string | null,
) {
  localStorage.setItem(CONVERSATIONS_STORAGE_KEY, JSON.stringify(conversations));
  localStorage.setItem(ACTIVE_CONVERSATION_STORAGE_KEY, JSON.stringify(activeId));
}
