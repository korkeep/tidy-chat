// Shapes shared by the MCP Inspector UI and the `/api/mcp/*` routes. They
// mirror the MCP spec (2025-11-25 and 2026-07-28) for the fields the UI uses.

export type TransportType = "stdio" | "http";

export type KeyValue = { key: string; value: string };

/**
 * Which protocol era to negotiate:
 * - `auto`: probe with `server/discover` (2026-07-28), fall back to `initialize`
 * - `legacy`: 2025-era `initialize` handshake only
 * - `modern`: require 2026-07-28, no fallback
 */
export type ProtocolMode = "auto" | "legacy" | "modern";

export type StdioConfig = {
  transport: "stdio";
  command: string;
  args: string[];
  env: KeyValue[];
};

export type HttpConfig = {
  transport: "http";
  url: string;
  headers: KeyValue[];
};

/** Inspector-only settings; not part of the standard `mcpServers` format. */
export type InspectorSettings = {
  protocol?: ProtocolMode;
  /** Per-request timeout in ms (reset by progress notifications). */
  timeoutMs?: number;
  /** `file://` URIs answered to `roots/list`. */
  roots?: string[];
};

export type McpServer = {
  id: string;
  name: string;
} & (StdioConfig | HttpConfig) &
  InspectorSettings;

export const DEFAULT_TIMEOUT_MS = 60_000;

export type ConnectionStatus = "disconnected" | "connecting" | "connected" | "error";

/** Minimal JSON Schema subset used to render tool / prompt input forms. */
export type JsonSchemaProperty = {
  type?: "string" | "number" | "integer" | "boolean" | "object" | "array";
  description?: string;
  enum?: string[];
  default?: unknown;
};

export type JsonSchema = {
  type: "object";
  properties?: Record<string, JsonSchemaProperty>;
  required?: string[];
};

export type McpIcon = { src: string; mimeType?: string; sizes?: string[] };

/** Behaviour hints reported by the server. Untrusted unless the server is. */
export type ToolAnnotations = {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
};

export type McpTool = {
  name: string;
  title?: string;
  description?: string;
  icons?: McpIcon[];
  inputSchema: JsonSchema;
  outputSchema?: Record<string, unknown>;
  annotations?: ToolAnnotations;
};

export type McpResource = {
  uri: string;
  name: string;
  title?: string;
  description?: string;
  mimeType?: string;
  size?: number;
  icons?: McpIcon[];
};

export type McpResourceTemplate = {
  uriTemplate: string;
  name: string;
  title?: string;
  description?: string;
  mimeType?: string;
};

export type McpPromptArgument = {
  name: string;
  description?: string;
  required?: boolean;
};

export type McpPrompt = {
  name: string;
  title?: string;
  description?: string;
  arguments?: McpPromptArgument[];
};

/** Everything the Inspector knows about a connected server. */
export type ServerCapabilities = {
  serverInfo: { name: string; version: string; title?: string };
  protocolVersion: string;
  era: "legacy" | "modern" | "unknown";
  /** Raw `capabilities` object the server declared. */
  declared: Record<string, unknown>;
  /** Server-provided usage instructions (untrusted text). */
  instructions?: string;
  tools: McpTool[];
  resources: McpResource[];
  resourceTemplates: McpResourceTemplate[];
  prompts: McpPrompt[];
};

/** Methods the browser can send through `/api/mcp/call`. */
export const CALL_METHODS = [
  "tools/call",
  "resources/read",
  "prompts/get",
  "completion/complete",
  "resources/subscribe",
  "resources/unsubscribe",
  "logging/setLevel",
  "roots/update",
  "refresh",
] as const;
export type CallMethod = (typeof CALL_METHODS)[number];

/** Methods recorded in History and run through the request panels. */
export type RequestMethod = "tools/call" | "resources/read" | "prompts/get";

export type ConnectResponse = { sessionId: string; capabilities: ServerCapabilities };

export type HistoryEntry = {
  id: string;
  at: number;
  method: string;
  ok: boolean;
  durationMs: number;
  request: unknown;
  response: unknown;
};
