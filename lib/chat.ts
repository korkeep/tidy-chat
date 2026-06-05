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
  /** Conversation the reply belongs to; tool media is stored under it. */
  conversationId?: string;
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

/** A conversation without its messages, as listed in the sidebar. */
export type ConversationMeta = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
};

export type Conversation = ConversationMeta & {
  messages: ChatMessage[];
};

/** A message with its index in the conversation, as sent to the data API. */
export type StoredMessage = ChatMessage & { position: number };

const TITLE_MAX_LENGTH = 30;

export function titleFromMessage(content: string) {
  const line = content.trim().split("\n")[0].replace(/\s+/g, " ");
  return line.length > TITLE_MAX_LENGTH
    ? `${line.slice(0, TITLE_MAX_LENGTH)}…`
    : line || "새 채팅";
}
