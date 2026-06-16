// Events streamed from a server-side MCP session to the browser over
// `GET /api/mcp/events` (Server-Sent Events). Shared by both sides.

import type { McpPrompt, McpResource, McpTool } from "@/lib/mcp/types";

export const LOG_LEVELS = [
  "debug",
  "info",
  "notice",
  "warning",
  "error",
  "critical",
  "alert",
  "emergency",
] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Server → client requests the Inspector asks a person to answer. */
export type ServerRequestMethod = "elicitation/create" | "sampling/createMessage";

export type SessionEventBody =
  | { type: "log"; level: LogLevel; logger?: string; data: unknown }
  | { type: "stderr"; line: string }
  | { type: "progress"; callId: string; progress: number; total?: number; message?: string }
  | { type: "list_changed"; kind: "tools"; items: McpTool[] }
  | { type: "list_changed"; kind: "prompts"; items: McpPrompt[] }
  | { type: "list_changed"; kind: "resources"; items: McpResource[] }
  | { type: "resource_updated"; uri: string }
  | { type: "roots_listed"; roots: { uri: string; name?: string }[] }
  | {
      type: "server_request";
      requestId: string;
      method: ServerRequestMethod;
      params: Record<string, unknown>;
    }
  | { type: "server_request_resolved"; requestId: string; outcome: "answered" | "timeout" }
  | { type: "closed"; reason: string };

export type SessionEvent = SessionEventBody & { seq: number; at: number };
