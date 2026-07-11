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
import { loadServers } from "@/lib/mcp/config";
import type { ConnectionStatus, McpServer, McpTool } from "@/lib/mcp/types";

/** Server ids the chat should connect to, remembered across visits. */
const ENABLED_STORAGE_KEY = "tidy-chat:chat-mcp-enabled";

export type ChatMcpConnection = {
  status: ConnectionStatus;
  sessionId?: string;
  /** Identifies the in-flight connect attempt. */
  attempt?: string;
  tools: McpTool[];
  error?: string;
};

function loadEnabled(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(ENABLED_STORAGE_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((v) => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function saveEnabled(ids: string[]) {
  try {
    localStorage.setItem(ENABLED_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Storage full or disabled; the choice just won't persist.
  }
}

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

  // Restore after mount (localStorage) and reconnect the servers left enabled.
  useEffect(() => {
    const saved = loadServers();
    const ids = loadEnabled().filter((id) => saved.some((s) => s.id === id));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setServers(saved);
    setEnabled(ids);
    for (const server of saved) if (ids.includes(server.id)) void connect(server);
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
    const saved = loadServers();
    setServers(saved);
    for (const id of Object.keys(connectionsRef.current)) {
      if (!saved.some((s) => s.id === id)) disconnect(id);
    }
    setEnabled((prev) => {
      const next = prev.filter((id) => saved.some((s) => s.id === id));
      if (next.length !== prev.length) saveEnabled(next);
      return next;
    });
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
