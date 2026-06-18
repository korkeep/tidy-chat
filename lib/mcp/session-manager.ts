// Server-only: holds live MCP client connections for the Inspector.
// STDIO servers are child processes of the Next.js server, so the browser can
// only reach them through these sessions. Everything the server sends on its
// own (logs, progress, list changes, elicitation / sampling requests) is
// buffered as SessionEvents and streamed to the browser by /api/mcp/events.

import {
  Client,
  LOG_LEVEL_META_KEY,
  StreamableHTTPClientTransport,
  type McpSubscription,
  type RequestOptions,
} from "@modelcontextprotocol/client";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/client/stdio";

import { expandServerVars } from "@/lib/mcp/expand-vars";
import type {
  LogLevel,
  ServerRequestMethod,
  SessionEvent,
  SessionEventBody,
} from "@/lib/mcp/events";
import {
  DEFAULT_TIMEOUT_MS,
  type CallMethod,
  type KeyValue,
  type McpServer,
  type McpTool,
  type ServerCapabilities,
} from "@/lib/mcp/types";

type Root = { uri: string; name?: string };

type Pending = {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

type Session = {
  id: string;
  client: Client;
  /** Last lines the STDIO process wrote to stderr (for error messages). */
  stderr: string[];
  closed: boolean;
  lastUsed: number;
  timeoutMs: number;
  roots: Root[];
  logLevel?: LogLevel;
  /** URIs subscribed for `notifications/resources/updated`. */
  subscriptions: Set<string>;
  /** 2026-era `subscriptions/listen` stream carrying resource subscriptions. */
  listen?: McpSubscription;
  /** Server → client requests waiting for a person to answer in the browser. */
  pending: Map<string, Pending>;
  /** Last time a running call showed signs of life (progress, answered request). */
  lastActivity: number;
  seq: number;
  events: SessionEvent[];
  listeners: Set<(event: SessionEvent) => void>;
};

const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const SERVER_REQUEST_TIMEOUT_MS = 10 * 60 * 1000;
/** Hard cap for one call; the per-server timeout below is an inactivity timeout. */
const MAX_CALL_MS = 30 * 60 * 1000;
const STDERR_LINES = 50;
const EVENT_BUFFER = 500;

// Keep sessions on globalThis so dev-server module reloads don't orphan
// child processes.
const store = globalThis as typeof globalThis & {
  __mcpSessions?: Map<string, Session>;
  __mcpSweeper?: ReturnType<typeof setInterval>;
};
const sessions = (store.__mcpSessions ??= new Map());

if (!store.__mcpSweeper) {
  store.__mcpSweeper = setInterval(() => {
    const now = Date.now();
    for (const s of sessions.values()) {
      if (s.closed || now - s.lastUsed > IDLE_TIMEOUT_MS) void closeSession(s.id);
    }
  }, 60_000);
  store.__mcpSweeper.unref?.();
}

export class SessionError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function toRecord(pairs: KeyValue[]) {
  return Object.fromEntries(pairs.filter((p) => p.key.trim()).map((p) => [p.key.trim(), p.value]));
}

/** Includes nested causes, e.g. "fetch failed: connect ECONNREFUSED 127.0.0.1:3001". */
function describeError(e: unknown): string {
  const parts: string[] = [];
  let current: unknown = e;
  for (let depth = 0; current && depth < 4; depth++) {
    const message = current instanceof Error ? current.message : String(current);
    if (message && !parts.includes(message)) parts.push(message);
    current = current instanceof Error ? current.cause : undefined;
  }
  return parts.join(": ") || "알 수 없는 오류";
}

function withStderr(message: string, stderr: string[]) {
  const tail = stderr.slice(-10).join("\n").trim();
  return tail ? `${message}\n\n[stderr]\n${tail}` : message;
}

function emit(session: Session, body: SessionEventBody) {
  const event = { ...body, seq: ++session.seq, at: Date.now() } as SessionEvent;
  session.events.push(event);
  if (session.events.length > EVENT_BUFFER) session.events.shift();
  for (const listener of session.listeners) listener(event);
}

function toRoots(uris: string[] | undefined): Root[] {
  return (uris ?? []).map((uri) => ({ uri, name: uri.split("/").filter(Boolean).at(-1) }));
}

/**
 * Hands a server → client request to the browser and waits for a person to
 * answer it via /api/mcp/respond. `onTimeout` is the answer used if nobody does.
 */
function askBrowser(
  session: Session,
  method: ServerRequestMethod,
  params: Record<string, unknown>,
  onTimeout: () => unknown,
): Promise<unknown> {
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      session.pending.delete(requestId);
      emit(session, { type: "server_request_resolved", requestId, outcome: "timeout" });
      try {
        resolve(onTimeout());
      } catch (e) {
        reject(e as Error);
      }
    }, SERVER_REQUEST_TIMEOUT_MS);
    session.pending.set(requestId, { resolve, reject, timer });
    emit(session, { type: "server_request", requestId, method, params });
  });
}

export async function openSession(
  config: McpServer,
): Promise<{ sessionId: string; capabilities: ServerCapabilities }> {
  const { server, missing, empty } = expandServerVars(config);
  if (missing.length > 0) {
    throw new SessionError(
      `설정에서 참조한 환경 변수가 없습니다: ${missing.join(", ")}
` +
        "Next.js 서버의 .env.local에 추가하고 서버를 재시작하거나, 서버 설정에 값을 직접 입력하세요.",
      400,
    );
  }

  const session = {
    id: crypto.randomUUID(),
    stderr: [],
    closed: false,
    lastUsed: Date.now(),
    timeoutMs: server.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    roots: toRoots(server.roots),
    subscriptions: new Set(),
    pending: new Map(),
    lastActivity: Date.now(),
    seq: 0,
    events: [],
    listeners: new Set(),
  } as Omit<Session, "client"> as Session;

  const listChanged = <T>(kind: "tools" | "prompts" | "resources") => ({
    autoRefresh: true,
    onChanged: (error: Error | null, items: T[] | null) => {
      if (error) {
        emit(session, { type: "log", level: "error", logger: "inspector", data: describeError(error) });
      } else if (items) {
        emit(session, { type: "list_changed", kind, items } as SessionEventBody);
      }
    },
  });

  const client = new Client(
    { name: "tidy-chat-inspector", version: "0.2.0" },
    {
      capabilities: {
        sampling: {},
        elicitation: { form: {}, url: {} },
        roots: { listChanged: true },
      },
      versionNegotiation:
        server.protocol === "modern"
          ? { mode: { pin: "2026-07-28" } }
          : server.protocol === "legacy"
            ? { mode: "legacy" }
            : { mode: "auto" },
      listChanged: {
        tools: listChanged("tools"),
        prompts: listChanged("prompts"),
        resources: listChanged("resources"),
      },
    },
  );
  session.client = client;

  client.setRequestHandler("elicitation/create", async (request) => {
    const result = await askBrowser(
      session,
      "elicitation/create",
      request.params as Record<string, unknown>,
      () => ({ action: "cancel" }),
    );
    return result as never;
  });
  client.setRequestHandler("sampling/createMessage", async (request) => {
    const result = await askBrowser(
      session,
      "sampling/createMessage",
      request.params as Record<string, unknown>,
      () => {
        throw new Error("Sampling 요청에 대한 응답이 시간 내에 오지 않았습니다.");
      },
    );
    return result as never;
  });
  if (empty.length > 0) {
    emit(session, {
      type: "log",
      level: "warning",
      logger: "inspector",
      data: `빈 값으로 치환된 환경 변수: ${empty.join(", ")} (.env.local에 설정되지 않음)`,
    });
  }

  client.setRequestHandler("roots/list", async () => {
    emit(session, { type: "roots_listed", roots: session.roots });
    return { roots: session.roots };
  });
  client.setNotificationHandler("notifications/message", (n) => {
    emit(session, {
      type: "log",
      level: n.params.level as LogLevel,
      logger: n.params.logger,
      data: n.params.data,
    });
  });
  client.setNotificationHandler("notifications/resources/updated", (n) => {
    emit(session, { type: "resource_updated", uri: n.params.uri });
  });
  client.onclose = () => {
    if (session.closed) return;
    session.closed = true;
    emit(session, {
      type: "closed",
      reason: withStderr("서버 연결이 끊어졌습니다.", session.stderr),
    });
  };

  let transport;
  if (server.transport === "stdio") {
    const stdio = new StdioClientTransport({
      command: server.command,
      args: server.args,
      // Passing `env` replaces the default environment, so keep PATH etc.
      env: { ...getDefaultEnvironment(), ...toRecord(server.env) },
      stderr: "pipe",
    });
    stdio.stderr?.on("data", (chunk: Buffer) => {
      for (const line of chunk.toString("utf8").split(/\r?\n/)) {
        if (!line) continue;
        session.stderr.push(line);
        emit(session, { type: "stderr", line });
      }
      if (session.stderr.length > STDERR_LINES) {
        session.stderr.splice(0, session.stderr.length - STDERR_LINES);
      }
    });
    transport = stdio;
  } else {
    transport = new StreamableHTTPClientTransport(new URL(server.url), {
      requestInit: { headers: toRecord(server.headers) },
    });
  }

  try {
    await client.connect(transport);
    const capabilities = await listCapabilities(client);
    sessions.set(session.id, session);
    return { sessionId: session.id, capabilities };
  } catch (e) {
    session.closed = true;
    await client.close().catch(() => {});
    throw new SessionError(withStderr(describeError(e), session.stderr), 502);
  }
}

async function listCapabilities(client: Client): Promise<ServerCapabilities> {
  const declared = client.getServerCapabilities() ?? {};
  const fresh = { cacheMode: "bypass" } as const;
  // Only ask for what the server advertises; others reject with "method not found".
  // The list calls follow `nextCursor` pages and return the full list.
  const [tools, resources, templates, prompts] = await Promise.all([
    declared.tools ? client.listTools(undefined, fresh) : null,
    declared.resources ? client.listResources(undefined, fresh) : null,
    declared.resources ? client.listResourceTemplates(undefined, fresh) : null,
    declared.prompts ? client.listPrompts(undefined, fresh) : null,
  ]);
  const info = client.getServerVersion();

  return {
    serverInfo: {
      name: info?.name ?? "unknown",
      version: info?.version ?? "?",
      title: info?.title,
    },
    protocolVersion: client.getNegotiatedProtocolVersion() ?? "unknown",
    era: client.getProtocolEra() ?? "unknown",
    declared: declared as Record<string, unknown>,
    instructions: client.getInstructions(),
    tools: (tools?.tools ?? []) as ServerCapabilities["tools"],
    resources: (resources?.resources ?? []) as ServerCapabilities["resources"],
    resourceTemplates: (templates?.resourceTemplates ??
      []) as ServerCapabilities["resourceTemplates"],
    prompts: (prompts?.prompts ?? []) as ServerCapabilities["prompts"],
  };
}

function getSession(id: string) {
  const session = sessions.get(id);
  if (!session) throw new SessionError("세션이 없습니다. 다시 연결하세요.", 404);
  if (session.closed) {
    sessions.delete(id);
    throw new SessionError(withStderr("서버 연결이 끊어졌습니다.", session.stderr), 410);
  }
  session.lastUsed = Date.now();
  return session;
}

/** 2026-era requests carry the log level per request instead of logging/setLevel. */
function requestMeta(session: Session) {
  if (session.client.getProtocolEra() !== "modern" || !session.logLevel) return {};
  return { _meta: { [LOG_LEVEL_META_KEY]: session.logLevel } };
}

/**
 * Request options for a long call: progress goes to the browser, and the call
 * is aborted after `timeoutMs` with no progress — but never while a person is
 * still answering an elicitation / sampling request the call is waiting on.
 */
function callOptions(session: Session, signal: AbortSignal, callId?: string) {
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  signal.addEventListener("abort", abort, { once: true });

  session.lastActivity = Date.now();
  const watchdog = setInterval(() => {
    if (session.pending.size > 0) session.lastActivity = Date.now();
    else if (Date.now() - session.lastActivity > session.timeoutMs) {
      controller.abort(
        new Error(`${Math.round(session.timeoutMs / 1000)}초 동안 응답이 없어 요청을 중단했습니다.`),
      );
    }
  }, 1000);

  const options: RequestOptions = {
    signal: controller.signal,
    timeout: MAX_CALL_MS,
    onprogress: (p) => {
      session.lastActivity = Date.now();
      if (callId) {
        emit(session, {
          type: "progress",
          callId,
          progress: p.progress,
          total: p.total,
          message: p.message,
        });
      }
    },
  };
  const done = () => {
    clearInterval(watchdog);
    signal.removeEventListener("abort", abort);
  };
  return { options, done };
}

async function updateListen(session: Session) {
  await session.listen?.close().catch(() => {});
  session.listen = undefined;
  if (session.subscriptions.size > 0) {
    session.listen = await session.client.listen({
      resourceSubscriptions: [...session.subscriptions],
    });
  }
}

export async function callSession(
  id: string,
  method: CallMethod,
  params: Record<string, unknown>,
  ctx: { signal: AbortSignal; callId?: string },
): Promise<unknown> {
  const session = getSession(id);
  const { client } = session;
  const modern = client.getProtocolEra() === "modern";
  const name = String(params.name ?? "");
  const args = (params.arguments ?? {}) as Record<string, unknown>;

  switch (method) {
    case "tools/call":
    case "resources/read":
    case "prompts/get": {
      const { options, done } = callOptions(session, ctx.signal, ctx.callId);
      try {
        if (method === "tools/call") {
          return await client.callTool(
            { name, arguments: args, ...requestMeta(session) },
            options,
          );
        }
        if (method === "resources/read") {
          return await client.readResource(
            { uri: String(params.uri ?? ""), ...requestMeta(session) },
            { ...options, cacheMode: "bypass" },
          );
        }
        return await client.getPrompt(
          {
            name,
            arguments: Object.fromEntries(Object.entries(args).map(([k, v]) => [k, String(v)])),
            ...requestMeta(session),
          },
          options,
        );
      } finally {
        done();
      }
    }
    case "completion/complete":
      return client.complete(params as never, { signal: ctx.signal });

    case "resources/subscribe":
    case "resources/unsubscribe": {
      const uri = String(params.uri ?? "");
      const subscribe = method === "resources/subscribe";
      if (!modern) {
        await (subscribe
          ? client.subscribeResource({ uri })
          : client.unsubscribeResource({ uri }));
      }
      if (subscribe) session.subscriptions.add(uri);
      else session.subscriptions.delete(uri);
      if (modern) await updateListen(session);
      return { subscriptions: [...session.subscriptions] };
    }
    case "logging/setLevel": {
      const level = String(params.level ?? "") as LogLevel;
      session.logLevel = level;
      if (!modern) await client.setLoggingLevel(level);
      return { level };
    }
    case "roots/update": {
      const uris = Array.isArray(params.roots) ? params.roots.map(String) : [];
      session.roots = toRoots(uris);
      if (!modern) await client.sendRootsListChanged();
      return { roots: session.roots };
    }
    case "refresh":
      return listCapabilities(client);
  }
}

/** Current tool list of an open session (the SDK keeps it fresh on list changes). */
export async function listSessionTools(id: string): Promise<McpTool[]> {
  const session = getSession(id);
  if (!session.client.getServerCapabilities()?.tools) return [];
  const { tools } = await session.client.listTools();
  return tools as McpTool[];
}

/** Answers a pending elicitation / sampling request with what the person chose. */
export function respondToServerRequest(sessionId: string, requestId: string, result: unknown) {
  const session = getSession(sessionId);
  const pending = session.pending.get(requestId);
  if (!pending) throw new SessionError("대기 중인 서버 요청이 없습니다.", 404);
  clearTimeout(pending.timer);
  session.pending.delete(requestId);
  session.lastActivity = Date.now();
  emit(session, { type: "server_request_resolved", requestId, outcome: "answered" });
  if (result && typeof result === "object" && "error" in result) {
    pending.reject(new Error(String((result as { error: unknown }).error)));
  } else {
    pending.resolve(result);
  }
}

/**
 * Subscribes to a session's events, first replaying those after `afterSeq`.
 * Returns an unsubscribe function.
 */
export function subscribeEvents(
  sessionId: string,
  afterSeq: number,
  listener: (event: SessionEvent) => void,
) {
  const session = sessions.get(sessionId);
  if (!session) throw new SessionError("세션이 없습니다. 다시 연결하세요.", 404);
  for (const event of session.events) if (event.seq > afterSeq) listener(event);
  session.listeners.add(listener);
  return () => session.listeners.delete(listener);
}

export async function closeSession(id: string) {
  const session = sessions.get(id);
  if (!session) return;
  sessions.delete(id);
  for (const [requestId, pending] of session.pending) {
    clearTimeout(pending.timer);
    pending.reject(new Error("세션이 종료되었습니다."));
    session.pending.delete(requestId);
  }
  await session.listen?.close().catch(() => {});
  session.closed = true;
  emit(session, { type: "closed", reason: "연결을 해제했습니다." });
  session.listeners.clear();
  await session.client.close().catch(() => {});
}
