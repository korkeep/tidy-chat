"use client";

import { useEffect, useRef } from "react";

import type { SessionEvent } from "@/lib/mcp/events";

/**
 * Keeps one EventSource open per connected session and forwards its events.
 * `sessions` maps server id → session id. EventSource reconnects by itself and
 * sends Last-Event-ID, so the server replays anything missed.
 */
export function useSessionEvents(
  sessions: Record<string, string>,
  onEvent: (serverId: string, event: SessionEvent) => void,
) {
  const handlerRef = useRef(onEvent);
  useEffect(() => {
    handlerRef.current = onEvent;
  });

  const sourcesRef = useRef(new Map<string, { sessionId: string; source: EventSource }>());

  // Diff the wanted sessions against open sources on every change.
  const key = Object.entries(sessions)
    .map(([serverId, sessionId]) => `${serverId}:${sessionId}`)
    .sort()
    .join(",");

  useEffect(() => {
    const sources = sourcesRef.current;
    for (const [serverId, { sessionId, source }] of sources) {
      if (sessions[serverId] !== sessionId) {
        source.close();
        sources.delete(serverId);
      }
    }
    for (const [serverId, sessionId] of Object.entries(sessions)) {
      if (sources.has(serverId)) continue;
      const source = new EventSource(
        `/api/mcp/events?sessionId=${encodeURIComponent(sessionId)}`,
      );
      source.onmessage = (message) => {
        const event = JSON.parse(message.data) as SessionEvent;
        handlerRef.current(serverId, event);
        if (event.type === "closed") {
          source.close();
          sources.delete(serverId);
        }
      };
      sources.set(serverId, { sessionId, source });
    }
    // `key` captures `sessions`' contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    const sources = sourcesRef.current;
    return () => {
      for (const { source } of sources.values()) source.close();
      sources.clear();
    };
  }, []);
}
