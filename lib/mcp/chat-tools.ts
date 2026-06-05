// Server-only: exposes the tools of connected MCP sessions to Gemini as
// function declarations, and runs the calls the model makes.

import type { FunctionDeclaration } from "@google/genai";

import type { ChatMcpServer } from "@/lib/chat";
import { isStorableMedia, uploadAsset } from "@/lib/db/assets";
import { callSession, listSessionTools } from "@/lib/mcp/session-manager";
import type { McpTool } from "@/lib/mcp/types";

export type ChatTool = {
  /** Unique function name shown to the model. */
  fnName: string;
  sessionId: string;
  serverName: string;
  tool: McpTool;
};

export type ToolRun = {
  ok: boolean;
  /** Trimmed `CallToolResult` for the browser. */
  display?: unknown;
  /** What the model receives as the function response. */
  response: Record<string, unknown>;
  error?: string;
  durationMs: number;
};

/** Gemini: starts with a letter or `_`, then [A-Za-z0-9_.:-], at most 128 chars. */
const FN_NAME_MAX = 128;
/** Characters of tool output passed to the model per call. */
const MODEL_TEXT_LIMIT = 40_000;
/** Characters of text kept per content block for display and storage. */
const DISPLAY_TEXT_LIMIT = 8_000;
/** Inline media (base64 chars) kept for display; larger blobs are dropped. */
const DISPLAY_MEDIA_LIMIT = 150_000;

function slug(value: string) {
  const s = value.replace(/[^A-Za-z0-9_.:-]/g, "_");
  return /^[A-Za-z_]/.test(s) ? s : `_${s}`;
}

/** Collects the tools of every session; a failing server is reported, not fatal. */
export async function collectChatTools(servers: ChatMcpServer[]) {
  const tools: ChatTool[] = [];
  const errors: string[] = [];
  const used = new Set<string>();

  const lists = await Promise.allSettled(servers.map((s) => listSessionTools(s.sessionId)));
  lists.forEach((list, i) => {
    const server = servers[i];
    if (list.status === "rejected") {
      errors.push(`${server.serverName}: ${(list.reason as Error).message}`);
      return;
    }
    for (const tool of list.value) {
      // Prefix with the server so equal tool names on two servers stay apart.
      const base = `${slug(server.serverName)}__${slug(tool.name)}`.slice(0, FN_NAME_MAX);
      let fnName = base;
      for (let n = 2; used.has(fnName); n++) {
        const suffix = `_${n}`;
        fnName = base.slice(0, FN_NAME_MAX - suffix.length) + suffix;
      }
      used.add(fnName);
      tools.push({ fnName, sessionId: server.sessionId, serverName: server.serverName, tool });
    }
  });
  return { tools, errors };
}

/** Drops JSON Schema keywords Gemini rejects (`$schema`, `$id`). */
function cleanSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cleanSchema);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== "$schema" && key !== "$id")
      .map(([key, v]) => [key, cleanSchema(v)]),
  );
}

export function toFunctionDeclarations(tools: ChatTool[]): FunctionDeclaration[] {
  return tools.map(({ fnName, serverName, tool }) => ({
    name: fnName,
    description: [
      `[MCP server: ${serverName}, tool: ${tool.name}]`,
      tool.title && tool.title !== tool.name ? tool.title : "",
      tool.description ?? "",
    ]
      .filter(Boolean)
      .join("\n"),
    parametersJsonSchema: cleanSchema(tool.inputSchema ?? { type: "object" }),
  }));
}

function truncate(text: string, limit: number) {
  return text.length > limit ? `${text.slice(0, limit)}\n…(${text.length - limit}자 생략)` : text;
}

type Block = Record<string, unknown> & { type?: string };

/** Text the model reads for one content block. */
function blockToText(block: Block): string {
  switch (block.type) {
    case "text":
      return String(block.text ?? "");
    case "image":
    case "audio":
      return `[${block.type}: ${String(block.mimeType ?? "unknown")}]`;
    case "resource_link":
      return `[resource link: ${String(block.uri ?? "")}${block.name ? ` (${String(block.name)})` : ""}]`;
    case "resource": {
      const r = (block.resource ?? {}) as Record<string, unknown>;
      return typeof r.text === "string"
        ? `[resource ${String(r.uri ?? "")}]\n${r.text}`
        : `[resource ${String(r.uri ?? "")}: ${String(r.mimeType ?? "binary")}]`;
    }
    default:
      return JSON.stringify(block);
  }
}

function toModelResponse(result: Record<string, unknown>): Record<string, unknown> {
  const blocks = (Array.isArray(result.content) ? result.content : []) as Block[];
  const text = truncate(blocks.map(blockToText).join("\n\n"), MODEL_TEXT_LIMIT);
  if (result.isError) return { error: text || "도구가 오류를 반환했습니다." };
  if (result.structuredContent !== undefined) {
    return { output: result.structuredContent, ...(text && { text }) };
  }
  return { output: text };
}

/**
 * Moves an image / audio block's base64 data into Storage and returns the
 * block pointing at it (`src`), or `null` when it can't be stored there.
 */
async function storeMedia(block: Block, conversationId: string | undefined) {
  const mimeType = String(block.mimeType ?? "");
  if (!conversationId || typeof block.data !== "string" || !isStorableMedia(mimeType)) {
    return null;
  }
  try {
    const src = await uploadAsset(conversationId, mimeType, block.data);
    return { type: block.type, mimeType, src };
  } catch (e) {
    console.warn("Failed to store tool media", e);
    return null;
  }
}

/**
 * Keeps the result renderable but small enough to store with the message:
 * media goes to Storage (when the reply belongs to a saved conversation).
 */
async function toDisplay(
  result: Record<string, unknown>,
  conversationId: string | undefined,
): Promise<Record<string, unknown>> {
  const blocks = (Array.isArray(result.content) ? result.content : []) as Block[];
  const content = await Promise.all(blocks.map(async (block) => {
    if (block.type === "text") {
      return { ...block, text: truncate(String(block.text ?? ""), DISPLAY_TEXT_LIMIT) };
    }
    if ((block.type === "image" || block.type === "audio") && typeof block.data === "string") {
      const stored = await storeMedia(block, conversationId);
      if (stored) return stored;
    }
    if (typeof block.data === "string" && block.data.length > DISPLAY_MEDIA_LIMIT) {
      return { type: "text", text: `[${block.type}: ${String(block.mimeType ?? "")} — 표시하기에 너무 큼]` };
    }
    if (block.type === "resource") {
      const r = { ...((block.resource ?? {}) as Record<string, unknown>) };
      if (typeof r.text === "string") r.text = truncate(r.text, DISPLAY_TEXT_LIMIT);
      if (typeof r.blob === "string" && r.blob.length > DISPLAY_MEDIA_LIMIT) delete r.blob;
      return { ...block, resource: r };
    }
    return block;
  }));
  const display: Record<string, unknown> = { content };
  if (result.isError) display.isError = true;
  if (result.structuredContent !== undefined) {
    const json = JSON.stringify(result.structuredContent);
    display.structuredContent =
      json.length > DISPLAY_TEXT_LIMIT ? truncate(json, DISPLAY_TEXT_LIMIT) : result.structuredContent;
  }
  return display;
}

export async function runChatTool(
  tool: ChatTool,
  args: Record<string, unknown>,
  signal: AbortSignal,
  /** Where tool media is stored; without it large media is dropped. */
  conversationId?: string,
): Promise<ToolRun> {
  const started = performance.now();
  try {
    const result = (await callSession(
      tool.sessionId,
      "tools/call",
      { name: tool.tool.name, arguments: args },
      { signal },
    )) as Record<string, unknown>;
    const isError = Boolean(result.isError);
    return {
      ok: !isError,
      display: await toDisplay(result, conversationId),
      response: toModelResponse(result),
      durationMs: performance.now() - started,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      error: message,
      response: { error: message },
      durationMs: performance.now() - started,
    };
  }
}
