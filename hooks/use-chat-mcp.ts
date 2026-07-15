"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { PendingServerRequest } from "@/components/inspector/server-requests";
import { useSessionEvents } from "@/components/inspector/use-session-events";
import type { ChatMcpServer } from "@/lib/chat";
import {
  connectServer,
  disconnectOnUnload,
  disconnectServer,
  respondToServer,
} from "@/lib/mcp/client-api";
import { fetchServers, latestSaver, saveChatEnabled } from "@/lib/data-api";
import { ensureLocalImport } from "@/lib/local-import";
import type { ConnectionStatus, McpServer, McpTool } from "@/lib/mcp/types";

export type ChatMcpConnection = {
  status: ConnectionStatus;
  sessionId?: string;
  /** Identifies the in-flight connect attempt. */
  attempt?: string;
  tools: McpTool[];
  error?: string;
};

/**
 * MCP servers (configured in the Inspector) whose tools the chat can use.
 * The chat holds its own sessions, separate from the Inspector page's.
 */
export function useChatMcp() {
  const [servers, setServers] = useState<McpServer[]>([]);
  const [enabled, setEnabled] = useState<string[]>([]);
  const [connections, setConnections] = useState<Record<string, ChatMcpConnection>>({});
  const connectionsRef = useRef<Record<string, ChatMcpConnection>>({});
  const [requests, setRequests] = useState<PendingServerRequest[]>([]);
  /** Loading or saving the server list failed (e.g. the MCP API is off). */
  const [storeError, setStoreError] = useState<string | null>(null);
  const [saveEnabled] = useState(() =>
    latestSaver(saveChatEnabled, (e) =>
      setStoreError(e ? `선택을 저장하지 못했습니다: ${(e as Error).message}` : null),
    ),
  );

  // The ref is the source of truth so async callbacks see the latest state.
  const setConnection = useCallback((id: string, connection: ChatMcpConnection | null) => {
    const next = { ...connectionsRef.current };
    if (connection) next[id] = connection;
    else delete next[id];
    connectionsRef.current = next;
    setConnections(next);
  }, []);

  const connect = useCallback(
    async (server: McpServer) => {
      const attempt = crypto.randomUUID();
      setConnection(server.id, { status: "connecting", attempt, tools: [] });
      try {
        const { sessionId, capabilities } = await connectServer(server);
        if (connectionsRef.current[server.id]?.attempt !== attempt) {
          void disconnectServer(sessionId).catch(() => {});
          return;
        }
        setConnection(server.id, {
          status: "connected",
          sessionId,
          tools: capabilities.tools,
        });
      } catch (e) {
        if (connectionsRef.current[server.id]?.attempt !== attempt) return;
        setConnection(server.id, { status: "error", tools: [], error: (e as Error).message });
      }
    },
    [setConnection],
  );

  const disconnect = useCallback(
    (id: string) => {
      const sessionId = connectionsRef.current[id]?.sessionId;
      if (sessionId) void disconnectServer(sessionId).catch(() => {});
      setConnection(id, null);
      setRequests((q) => q.filter((r) => r.serverId !== id));
    },
    [setConnection],
  );

  // Load the saved servers (Supabase) and reconnect the ones left enabled.
  useEffect(() => {
    let cancelled = false;
    ensureLocalImport()
      .then(fetchServers)
      .then(({ servers: saved, chatEnabled }) => {
        if (cancelled) return;
        setServers(saved);
        setEnabled(chatEnabled);
        for (const server of saved) if (chatEnabled.includes(server.id)) void connect(server);
      })
      .catch((e) => !cancelled && setStoreError((e as Error).message));
    return () => {
      cancelled = true;
    };
  }, [connect]);

  // Close server-side sessions (and STDIO processes) when the page goes away.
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

  /** Re-reads the server list, which the Inspector may have changed. */
  const reloadServers = useCallback(() => {
    fetchServers()
      .then(({ servers: saved }) => {
        setServers(saved);
        setStoreError(null);
        for (const id of Object.keys(connectionsRef.current)) {
          if (!saved.some((s) => s.id === id)) disconnect(id);
        }
        // Deleted servers drop out of the stored selection with their rows.
        setEnabled((prev) => prev.filter((id) => saved.some((s) => s.id === id)));
      })
      .catch((e) => setStoreError((e as Error).message));
  }, [disconnect]);

  function toggle(id: string, on: boolean) {
    const server = servers.find((s) => s.id === id);
    if (!server) return;
    const next = on ? [...enabled.filter((e) => e !== id), id] : enabled.filter((e) => e !== id);
    setEnabled(next);
    saveEnabled(next);
    if (on) void connect(server);
    else disconnect(id);
  }

  function retry(id: string) {
    const server = servers.find((s) => s.id === id);
    if (server) void connect(server);
  }

  const liveSessions = Object.fromEntries(
    Object.entries(connections)
      .filter(([, c]) => c.status === "connected" && c.sessionId)
      .map(([id, c]) => [id, c.sessionId as string]),
  );

  useSessionEvents(liveSessions, (serverId, event) => {
    const current = connectionsRef.current[serverId];
    if (!current?.sessionId) return;
    switch (event.type) {
      case "list_changed":
        if (event.kind === "tools") setConnection(serverId, { ...current, tools: event.items });
        break;
      case "server_request": {
        const serverName = servers.find((s) => s.id === serverId)?.name ?? serverId;
        setRequests((q) =>
          q.some((r) => r.requestId === event.requestId)
            ? q
            : [
                ...q,
                {
                  serverId,
                  serverName,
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
        setConnection(serverId, { status: "error", tools: [], error: event.reason });
        setRequests((q) => q.filter((r) => r.serverId !== serverId));
        break;
    }
  });

  /** Answers an elicitation / sampling request raised during a tool call. */
  async function respond(request: PendingServerRequest, result: unknown) {
    const sessionId = connectionsRef.current[request.serverId]?.sessionId;
    if (!sessionId) throw new Error("서버에 연결되어 있지 않습니다.");
    await respondToServer(sessionId, request.requestId, result);
    setRequests((q) => q.filter((r) => r.requestId !== request.requestId));
  }

  /** Connected servers to send with a chat request. */
  function activeServers(): ChatMcpServer[] {
    return servers.flatMap((s) => {
      const c = connectionsRef.current[s.id];
      return enabled.includes(s.id) && c?.status === "connected" && c.sessionId
        ? [{ sessionId: c.sessionId, serverName: s.name }]
        : [];
    });
  }

  const toolCount = servers.reduce(
    (n, s) =>
      enabled.includes(s.id) && connections[s.id]?.status === "connected"
        ? n + connections[s.id].tools.length
        : n,
    0,
  );

  return {
    servers,
    enabled,
    storeError,
    connections,
    requests,
    toolCount,
    toggle,
    retry,
    reloadServers,
    respond,
    activeServers,
  };
}
