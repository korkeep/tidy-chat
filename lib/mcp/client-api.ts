// Browser-side wrappers for the `/api/mcp/*` Route Handlers.

import type {
  CallMethod,
  ConnectResponse,
  McpServer,
  ServerCapabilities,
} from "@/lib/mcp/types";

export class McpApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }

  /** The server-side session is gone; the UI should show it as disconnected. */
  get sessionLost() {
    return this.status === 404 || this.status === 410;
  }
}

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new McpApiError(data?.error ?? `요청 실패 (${res.status})`, res.status);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export function connectServer(server: McpServer) {
  return post<ConnectResponse>("/api/mcp/connect", { server });
}

export async function callServer(
  sessionId: string,
  method: CallMethod,
  params: Record<string, unknown>,
  options: { callId?: string; signal?: AbortSignal } = {},
) {
  const data = await post<{ result: unknown }>(
    "/api/mcp/call",
    { sessionId, method, params, callId: options.callId },
    options.signal,
  );
  return data.result;
}

export async function refreshServer(sessionId: string) {
  return (await callServer(sessionId, "refresh", {})) as ServerCapabilities;
}

/** Answers an elicitation / sampling request; `{ error }` rejects it. */
export function respondToServer(sessionId: string, requestId: string, result: unknown) {
  return post<void>("/api/mcp/respond", { sessionId, requestId, result });
}

export function disconnectServer(sessionId: string) {
  return post<void>("/api/mcp/disconnect", { sessionId });
}

/** Best-effort close while the page is unloading (fetch may be cancelled). */
export function disconnectOnUnload(sessionId: string) {
  navigator.sendBeacon(
    "/api/mcp/disconnect",
    new Blob([JSON.stringify({ sessionId })], { type: "application/json" }),
  );
}
