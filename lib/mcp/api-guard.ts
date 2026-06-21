// Shared checks for the `/api/mcp/*` Route Handlers.
//
// These routes spawn processes (STDIO) and make outbound requests (HTTP) with
// whatever the caller sends, so they are effectively remote code execution.
// They are only enabled in development, or when MCP_INSPECTOR_ENABLED=true is
// set explicitly for a trusted, private deployment.

import { SessionError } from "@/lib/mcp/session-manager";
import type { InspectorSettings, KeyValue, McpServer } from "@/lib/mcp/types";

export function inspectorEnabled() {
  return (
    process.env.NODE_ENV !== "production" || process.env.MCP_INSPECTOR_ENABLED === "true"
  );
}

/**
 * Rejects disabled, cross-site and non-JSON requests, then returns the body.
 * Requiring `application/json` forces a CORS preflight for cross-origin
 * callers, and the Origin check blocks other sites from driving a local dev
 * server.
 */
export async function readJson(request: Request): Promise<unknown> {
  if (!inspectorEnabled()) {
    throw new SessionError(
      "MCP Inspector API가 비활성화되어 있습니다. (MCP_INSPECTOR_ENABLED=true 필요)",
      403,
    );
  }
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) {
    throw new SessionError("다른 출처의 요청은 허용되지 않습니다.", 403);
  }
  if (!request.headers.get("content-type")?.includes("application/json")) {
    throw new SessionError("Content-Type은 application/json이어야 합니다.", 415);
  }
  try {
    return await request.json();
  } catch {
    throw new SessionError("요청 본문이 올바른 JSON이 아닙니다.", 400);
  }
}

/**
 * Guard for routes outside `/api/mcp/*` that drive MCP sessions (the chat's
 * tool calls): same enable flag and same-origin rule as `readJson`.
 */
export function checkMcpAccess(request: Request) {
  if (!inspectorEnabled()) {
    throw new SessionError("MCP 도구 사용이 비활성화되어 있습니다. (MCP_INSPECTOR_ENABLED=true 필요)", 403);
  }
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) {
    throw new SessionError("다른 출처의 요청은 허용되지 않습니다.", 403);
  }
}

/**
 * Guard for GET endpoints (EventSource can't set headers): the API must be
 * enabled and the browser must report a same-origin fetch.
 */
export function checkReadRequest(request: Request) {
  if (!inspectorEnabled()) {
    throw new SessionError("MCP Inspector API가 비활성화되어 있습니다.", 403);
  }
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    throw new SessionError("다른 출처의 요청은 허용되지 않습니다.", 403);
  }
}

export function errorResponse(e: unknown) {
  const status = e instanceof SessionError ? e.status : 500;
  const message = e instanceof Error ? e.message : String(e);
  return Response.json({ error: message }, { status });
}

function isKeyValues(v: unknown): v is KeyValue[] {
  return (
    Array.isArray(v) &&
    v.every((kv) => kv && typeof kv.key === "string" && typeof kv.value === "string")
  );
}

export function parseRoots(v: unknown): string[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || !v.every((r) => typeof r === "string")) {
    throw new SessionError("roots는 문자열 배열이어야 합니다.", 400);
  }
  for (const uri of v) {
    if (!uri.startsWith("file://")) {
      throw new SessionError(`root는 file:// URI여야 합니다: ${uri}`, 400);
    }
  }
  return v;
}

function parseSettings(s: Record<string, unknown>): InspectorSettings {
  const protocol = s.protocol ?? "auto";
  if (protocol !== "auto" && protocol !== "legacy" && protocol !== "modern") {
    throw new SessionError("protocol은 auto, legacy, modern 중 하나여야 합니다.", 400);
  }
  const timeoutMs = s.timeoutMs === undefined ? undefined : Number(s.timeoutMs);
  if (timeoutMs !== undefined && !(timeoutMs >= 1000 && timeoutMs <= 30 * 60 * 1000)) {
    throw new SessionError("timeoutMs는 1초 ~ 30분 사이여야 합니다.", 400);
  }
  return { protocol, timeoutMs, roots: parseRoots(s.roots) };
}

export function parseServer(v: unknown): McpServer {
  const s = (v ?? {}) as Record<string, unknown>;
  const base = { id: String(s.id ?? ""), name: String(s.name ?? ""), ...parseSettings(s) };
  if (
    s.transport === "stdio" &&
    typeof s.command === "string" &&
    s.command.trim() &&
    Array.isArray(s.args) &&
    s.args.every((a) => typeof a === "string") &&
    isKeyValues(s.env)
  ) {
    return { ...base, transport: "stdio", command: s.command, args: s.args, env: s.env };
  }
  if (s.transport === "http" && typeof s.url === "string" && isKeyValues(s.headers)) {
    let url: URL;
    try {
      url = new URL(s.url);
    } catch {
      throw new SessionError("올바른 URL이 아닙니다.", 400);
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new SessionError("http 또는 https URL만 지원합니다.", 400);
    }
    return { ...base, transport: "http", url: s.url, headers: s.headers };
  }
  throw new SessionError("서버 설정이 올바르지 않습니다.", 400);
}
