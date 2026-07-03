"use client";

import { useCallback, useEffect, useState } from "react";

import {
  loadConversations,
  saveConversations,
  titleFromMessage,
  type ChatMessage,
  type Conversation,
} from "@/lib/chat";

type State = {
  conversations: Conversation[];
  /** `null` means a new, not-yet-saved chat. */
  activeId: string | null;
};

export function useConversations() {
  const [state, setState] = useState<State>({ conversations: [], activeId: null });
  const [hydrated, setHydrated] = useState(false);

  // localStorage is only available in the browser, so restore after mount.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState(loadConversations());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) saveConversations(state.conversations, state.activeId);
  }, [state, hydrated]);

  const select = useCallback((id: string | null) => {
    setState((s) => ({ ...s, activeId: id }));
  }, []);

  /** Creates a conversation that starts with `firstMessage` and makes it active. */
  const create = useCallback((firstMessage: ChatMessage) => {
    const now = Date.now();
    const conversation: Conversation = {
      id: crypto.randomUUID(),
      title: titleFromMessage(firstMessage.content),
      messages: [firstMessage],
      createdAt: now,
      updatedAt: now,
    };
    setState((s) => ({
      conversations: [conversation, ...s.conversations],
      activeId: conversation.id,
    }));
    return conversation.id;
  }, []);

  const updateMessages = useCallback(
    (id: string, update: (messages: ChatMessage[]) => ChatMessage[]) => {
      setState((s) => ({
        ...s,
        conversations: s.conversations.map((c) =>
          c.id === id
            ? { ...c, messages: update(c.messages), updatedAt: Date.now() }
            : c,
        ),
      }));
    },
    [],
  );

  const rename = useCallback((id: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    setState((s) => ({
      ...s,
      conversations: s.conversations.map((c) =>
        c.id === id ? { ...c, title: trimmed } : c,
      ),
    }));
  }, []);

  const remove = useCallback((id: string) => {
    setState((s) => ({
      conversations: s.conversations.filter((c) => c.id !== id),
      activeId: s.activeId === id ? null : s.activeId,
    }));
  }, []);

  const conversations = [...state.conversations].sort(
    (a, b) => b.updatedAt - a.updatedAt,
  );

  return {
    hydrated,
    conversations,
    activeId: state.activeId,
    active: state.conversations.find((c) => c.id === state.activeId) ?? null,
    select,
    create,
    updateMessages,
    rename,
    remove,
  };
}
