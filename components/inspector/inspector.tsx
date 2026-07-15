"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Download,
  Globe,
  MessageSquare,
  Plus,
  ServerCog,
  Terminal,
  Upload,
} from "lucide-react";

import { ExportDialog, ImportDialog } from "@/components/inspector/config-dialog";
import { ServerDialog } from "@/components/inspector/server-dialog";
import {
  ServerRequestDialog,
  type PendingServerRequest,
} from "@/components/inspector/server-requests";
import {
  EMPTY_CONNECTION,
  ServerView,
  StatusDot,
  Welcome,
  type Connection,
} from "@/components/inspector/server-view";
import type { SessionApi } from "@/components/inspector/session-context";
import { useSessionEvents } from "@/components/inspector/use-session-events";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  callServer,
  connectServer,
  disconnectOnUnload,
  disconnectServer,
  McpApiError,
  refreshServer,
  respondToServer,
} from "@/lib/mcp/client-api";
import { fetchServers, latestSaver, saveServers as saveServerList } from "@/lib/data-api";
import { ensureLocalImport } from "@/lib/local-import";
import type { LogLevel, SessionEvent } from "@/lib/mcp/events";
import { SAMPLE_SERVERS } from "@/lib/mcp/samples";
import type { CallMethod, HistoryEntry, McpServer, RequestMethod } from "@/lib/mcp/types";
import { cn } from "@/lib/utils";

const MAX_EVENTS = 500;

/** Connection settings that require reconnecting when edited (roots don't). */
function connectionKey(s: McpServer) {
  return JSON.stringify({ ...s, roots: undefined, name: undefined });
}

export function Inspector() {
  const [servers, setServers] = useState<McpServer[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [connections, setConnections] = useState<Record<string, Connection>>({});
  const connectionsRef = useRef<Record<string, Connection>>({});
  const [history, setHistory] = useState<Record<string, HistoryEntry[]>>({});
  const [requests, setRequests] = useState<PendingServerRequest[]>([]);

  const [editing, setEditing] = useState<McpServer | null>(null);
  const [serverDialogOpen, setServerDialogOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<McpServer | null>(null);

  const [storeError, setStoreError] = useState<string | null>(null);
  /** The list as loaded; saving starts with the first change after it. */
  const loadedServersRef = useRef<McpServer[] | null>(null);
  const [saveServers] = useState(() =>
    latestSaver(saveServerList, (e) =>
      setStoreError(e ? `서버 목록을 저장하지 못했습니다: ${(e as Error).message}` : null),
    ),
  );

  // Server configs live in Supabase (through /api/data/mcp-servers).
  useEffect(() => {
    let cancelled = false;
    ensureLocalImport()
      .then(fetchServers)
      .then(({ servers: saved }) => {
        if (cancelled) return;
        loadedServersRef.current = saved;
        setServers(saved);
        setSelectedId(saved[0]?.id ?? null);
      })
      .catch((e) => {
        if (!cancelled) setStoreError(`서버 목록을 불러오지 못했습니다: ${(e as Error).message}`);
      })
      .finally(() => !cancelled && setHydrated(true));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    // Never save when loading failed: that would overwrite the stored list.
    if (!loadedServersRef.current || servers === loadedServersRef.current) return;
    saveServers(servers);
  }, [servers, saveServers]);

  // Close server-side sessions (and STDIO processes) when the page goes away.
  // Unmounting via client-side navigation counts too.
  useEffect(() => {
    const closeAll = () => {
      for (const c of Object.values(connectionsRef.current)) {
        if (c.sessionId) disconnectOnUnload(c.sessionId);
      }
      connectionsRef.current = {};
    };
    window.addEventListener("pagehide", closeAll);
    return () => {
      window.removeEventListener("pagehide", closeAll);
      closeAll();
    };
  }, []);

  const selected = servers.find((s) => s.id === selectedId) ?? null;

  /* ------------------------------ connection state ----------------------------- */

  // The ref is the source of truth so async callbacks see the latest state.
  function setConnection(id: string, connection: Connection | null) {
    const next = { ...connectionsRef.current };
    if (connection) next[id] = connection;
    else delete next[id];
    connectionsRef.current = next;
    setConnections(next);
  }

  function updateConnection(id: string, update: (c: Connection) => Connection) {
    const current = connectionsRef.current[id];
    if (current) setConnection(id, update(current));
  }

  async function connect(id: string) {
    const server = servers.find((s) => s.id === id);
    if (!server) return;
    // Each attempt gets a token so a stale result (user hit disconnect, or
    // connected again) is discarded instead of overwriting newer state.
    const attempt = crypto.randomUUID();
    setConnection(id, { ...EMPTY_CONNECTION, status: "connecting", attempt });
    try {
      const { sessionId, capabilities } = await connectServer(server);
      if (connectionsRef.current[id]?.attempt !== attempt) {
        void disconnectServer(sessionId).catch(() => {});
        return;
      }
      updateConnection(id, (c) => ({ ...c, status: "connected", sessionId, capabilities }));
    } catch (e) {
      if (connectionsRef.current[id]?.attempt !== attempt) return;
      updateConnection(id, (c) => ({ ...c, status: "error", error: (e as Error).message }));
    }
  }

  function disconnect(id: string) {
    const sessionId = connectionsRef.current[id]?.sessionId;
    if (sessionId) void disconnectServer(sessionId).catch(() => {});
    setConnection(id, null);
    setRequests((q) => q.filter((r) => r.serverId !== id));
  }

  function markLost(id: string, error: string) {
    updateConnection(id, (c) => ({ ...c, status: "error", sessionId: undefined, error }));
    setRequests((q) => q.filter((r) => r.serverId !== id));
  }

  function handleCallError(id: string, e: unknown) {
    if (e instanceof McpApiError && e.sessionLost) markLost(id, e.message);
  }

  async function refresh(id: string) {
    const sessionId = connectionsRef.current[id]?.sessionId;
    if (!sessionId) return;
    try {
      const capabilities = await refreshServer(sessionId);
      updateConnection(id, (c) => ({ ...c, capabilities }));
    } catch (e) {
      handleCallError(id, e);
    }
  }

  /* --------------------------------- events --------------------------------- */

  const liveSessions = Object.fromEntries(
    Object.entries(connections)
      .filter(([, c]) => c.status === "connected" && c.sessionId)
      .map(([id, c]) => [id, c.sessionId as string]),
  );

  useSessionEvents(liveSessions, (serverId, event) => {
    const connection = connectionsRef.current[serverId];
    if (!connection?.sessionId) return;

    switch (event.type) {
      case "progress":
        updateConnection(serverId, (c) => ({
          ...c,
          progress: {
            ...c.progress,
            [event.callId]: { progress: event.progress, total: event.total, message: event.message },
          },
        }));
        return;
      case "server_request": {
        const name = servers.find((s) => s.id === serverId)?.name ?? serverId;
        setRequests((q) =>
          q.some((r) => r.requestId === event.requestId)
            ? q
            : [
                ...q,
                {
                  serverId,
                  serverName: name,
                  requestId: event.requestId,
                  method: event.method,
                  params: event.params,
                },
              ],
        );
        break;
      }
      case "server_request_resolved":
        setRequests((q) => q.filter((r) => r.requestId !== event.requestId));
        break;
      case "closed":
        markLost(serverId, event.reason);
        break;
    }

    updateConnection(serverId, (c) => applyEvent(c, event));
  });

  /* --------------------------------- requests -------------------------------- */

  function requireSession(serverId: string) {
    const sessionId = connectionsRef.current[serverId]?.sessionId;
    if (!sessionId) throw new Error("서버에 연결되어 있지 않습니다.");
    return sessionId;
  }

  /** Sends one request on `serverId`'s session and records it in History. */
  async function sendRequest(
    serverId: string,
    method: RequestMethod,
    params: Record<string, unknown>,
    options: { callId: string; signal: AbortSignal },
  ) {
    const started = performance.now();
    let ok = true;
    let response: unknown;
    try {
      response = await callServer(requireSession(serverId), method, params, options);
      return response;
    } catch (e) {
      ok = false;
      response = { error: options.signal.aborted ? "취소됨" : (e as Error).message };
      handleCallError(serverId, e);
      throw e;
    } finally {
      updateConnection(serverId, (c) => {
        const progress = { ...c.progress };
        delete progress[options.callId];
        return { ...c, progress };
      });
      const entry: HistoryEntry = {
        id: crypto.randomUUID(),
        at: Date.now(),
        method,
        ok,
        durationMs: performance.now() - started,
        request: params,
        response,
      };
      setHistory((h) => ({ ...h, [serverId]: [entry, ...(h[serverId] ?? [])] }));
    }
  }

  async function rpc(serverId: string, method: CallMethod, params: Record<string, unknown>) {
    try {
      return await callServer(requireSession(serverId), method, params);
    } catch (e) {
      handleCallError(serverId, e);
      throw e;
    }
  }

  async function toggleSubscription(serverId: string, uri: string) {
    const subscribed = connectionsRef.current[serverId]?.subscriptions.includes(uri);
    const result = (await rpc(
      serverId,
      subscribed ? "resources/unsubscribe" : "resources/subscribe",
      { uri },
    )) as { subscriptions: string[] };
    updateConnection(serverId, (c) => ({ ...c, subscriptions: result.subscriptions }));
  }

  async function setLogLevel(serverId: string, level: LogLevel) {
    await rpc(serverId, "logging/setLevel", { level });
    updateConnection(serverId, (c) => ({ ...c, logLevel: level }));
  }

  function sessionApiFor(serverId: string): SessionApi {
    const c = connections[serverId] ?? EMPTY_CONNECTION;
    const declared = c.capabilities?.declared ?? {};
    const resources = declared.resources as { subscribe?: boolean } | undefined;
    return {
      call: (method, params, options) => sendRequest(serverId, method, params, options),
      rpc: (method, params) => rpc(serverId, method, params),
      progress: c.progress,
      supportsCompletions: Boolean(declared.completions),
      supportsSubscribe: Boolean(resources?.subscribe),
      subscriptions: c.subscriptions,
      toggleSubscription: (uri) => toggleSubscription(serverId, uri),
      resourceUpdates: c.resourceUpdates,
    };
  }

  async function respond(request: PendingServerRequest, result: unknown) {
    await respondToServer(requireSession(request.serverId), request.requestId, result);
    setRequests((q) => q.filter((r) => r.requestId !== request.requestId));
  }

  /* --------------------------------- servers -------------------------------- */

  function openAdd() {
    setEditing(null);
    setServerDialogOpen(true);
  }

  function saveServer(server: McpServer) {
    const previous = servers.find((s) => s.id === server.id);
    setServers((prev) =>
      prev.some((s) => s.id === server.id)
        ? prev.map((s) => (s.id === server.id ? server : s))
        : [...prev, server],
    );
    const live = connectionsRef.current[server.id];
    if (previous && live) {
      if (connectionKey(previous) !== connectionKey(server)) {
        // Transport / protocol / timeout changes need a new connection.
        disconnect(server.id);
      } else if (JSON.stringify(previous.roots ?? []) !== JSON.stringify(server.roots ?? [])) {
        // Roots can change live: the server is told via roots/list_changed.
        void rpc(server.id, "roots/update", { roots: server.roots ?? [] }).catch(() => {});
      }
    }
    setSelectedId(server.id);
    setServerDialogOpen(false);
  }

  function importServers(imported: McpServer[], replace: boolean) {
    setServers((prev) => {
      if (replace) return imported;
      // Same name overwrites the existing entry but keeps its id.
      const next = [...prev];
      for (const s of imported) {
        const i = next.findIndex((p) => p.name === s.name);
        if (i >= 0) next[i] = { ...s, id: next[i].id };
        else next.push(s);
      }
      return next;
    });
    if (replace) {
      for (const id of Object.keys(connectionsRef.current)) disconnect(id);
      setHistory({});
    }
    setSelectedId((id) => (replace || !id ? imported[0].id : id));
  }

  function removeServer(id: string) {
    setServers((prev) => prev.filter((s) => s.id !== id));
    disconnect(id);
    if (selectedId === id) setSelectedId(servers.find((s) => s.id !== id)?.id ?? null);
  }

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
        <Button
          variant="ghost"
          size="icon"
          aria-label="채팅으로 돌아가기"
          render={<Link href="/" />}
        >
          <MessageSquare />
        </Button>
        <h1 className="flex flex-1 items-center gap-2 truncate text-sm font-semibold">
          <ServerCog className="size-4" />
          MCP Inspector
        </h1>
        <Button variant="ghost" size="sm" onClick={() => setImportOpen(true)}>
          <Upload />
          <span className="max-sm:sr-only">가져오기</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setExportOpen(true)}
          disabled={servers.length === 0}
        >
          <Download />
          <span className="max-sm:sr-only">내보내기</span>
        </Button>
        <ThemeToggle />
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside className="flex max-h-48 shrink-0 flex-col border-b md:max-h-none md:w-64 md:border-r md:border-b-0">
          <div className="flex items-center justify-between px-3 pt-3 pb-2">
            <h2 className="text-xs font-medium text-muted-foreground">MCP 서버</h2>
            <Button variant="ghost" size="icon-xs" aria-label="서버 추가" onClick={openAdd}>
              <Plus />
            </Button>
          </div>
          <ul className="flex-1 overflow-y-auto px-2 pb-2">
            {servers.map((s) => {
              const status = connections[s.id]?.status ?? "disconnected";
              const waiting = requests.some((r) => r.serverId === s.id);
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(s.id)}
                    aria-current={s.id === selectedId || undefined}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
                      s.id === selectedId && "bg-muted",
                    )}
                  >
                    <StatusDot status={status} />
                    <span className="flex-1 truncate">{s.name}</span>
                    {waiting && (
                      <span className="text-xs text-amber-600 dark:text-amber-400">응답 대기</span>
                    )}
                    {s.transport === "stdio" ? (
                      <Terminal className="size-3.5 text-muted-foreground" />
                    ) : (
                      <Globe className="size-3.5 text-muted-foreground" />
                    )}
                  </button>
                </li>
              );
            })}
            {hydrated && servers.length === 0 && !storeError && (
              <li className="px-2.5 py-2 text-xs text-muted-foreground">등록된 서버가 없습니다.</li>
            )}
          </ul>
          {storeError && (
            <p role="alert" className="border-t px-3 py-2 text-xs text-destructive">
              {storeError}
            </p>
          )}
        </aside>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          {selected ? (
            <ServerView
              key={selected.id}
              server={selected}
              connection={connections[selected.id] ?? EMPTY_CONNECTION}
              history={history[selected.id] ?? []}
              session={sessionApiFor(selected.id)}
              onConnect={() => void connect(selected.id)}
              onDisconnect={() => disconnect(selected.id)}
              onRefresh={() => refresh(selected.id)}
              onEdit={() => {
                setEditing(selected);
                setServerDialogOpen(true);
              }}
              onDelete={() => setPendingDelete(selected)}
              onClearHistory={() => setHistory((h) => ({ ...h, [selected.id]: [] }))}
              onClearEvents={() => updateConnection(selected.id, (c) => ({ ...c, events: [] }))}
              onSeen={() =>
                updateConnection(selected.id, (c) => ({
                  ...c,
                  seenSeq: c.events.at(-1)?.seq ?? c.seenSeq,
                }))
              }
              onSetLogLevel={(level) => setLogLevel(selected.id, level)}
            />
          ) : (
            hydrated && (
              <Welcome
                onAdd={openAdd}
                onImport={() => setImportOpen(true)}
                onSamples={() =>
                  importServers(
                    SAMPLE_SERVERS.map((s) => ({ ...s, id: crypto.randomUUID() })),
                    false,
                  )
                }
              />
            )
          )}
        </main>
      </div>

      <ServerRequestDialog queue={requests} onRespond={respond} />
      <ServerDialog
        open={serverDialogOpen}
        onOpenChange={setServerDialogOpen}
        server={editing}
        existingNames={servers.map((s) => s.name)}
        onSave={saveServer}
      />
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} onImport={importServers} />
      <ExportDialog open={exportOpen} onOpenChange={setExportOpen} servers={servers} />

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>서버를 삭제할까요?</AlertDialogTitle>
            <AlertDialogDescription>
              &ldquo;{pendingDelete?.name}&rdquo; 서버 설정이 목록에서 제거됩니다.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (pendingDelete) removeServer(pendingDelete.id);
                setPendingDelete(null);
              }}
            >
              삭제
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Folds a session event into the connection state shown by the UI. */
function applyEvent(c: Connection, event: SessionEvent): Connection {
  if (event.type === "progress") return c;
  const next: Connection = { ...c, events: [...c.events, event].slice(-MAX_EVENTS) };

  if (event.type === "list_changed" && c.capabilities) {
    next.capabilities = { ...c.capabilities, [event.kind]: event.items };
  }
  if (event.type === "resource_updated") {
    next.resourceUpdates = { ...c.resourceUpdates, [event.uri]: event.at };
  }
  return next;
}
