"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  titleFromMessage,
  type ChatMessage,
  type Conversation,
  type ConversationMeta,
  type StoredMessage,
} from "@/lib/chat";
import {
  createConversation,
  deleteConversation,
  fetchConversations,
  fetchMessages,
  saveActiveConversation,
  saveMessages,
  updateConversation,
} from "@/lib/data-api";
import { ensureLocalImport } from "@/lib/local-import";

type State = {
  conversations: Conversation[];
  /** `null` means a new, not-yet-saved chat. */
  activeId: string | null;
};

/** What the server has for a conversation; `messages: null` = not loaded yet. */
type Saved = {
  title: string;
  updatedAt: number;
  messages: Map<string, ChatMessage> | null;
};

/** Collects changes for this long before writing them. */
const SYNC_DELAY_MS = 300;

function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

type SyncSnapshot = State & {
  streamingMessageId: string | null;
  loaded: ReadonlySet<string>;
};

/**
 * Writes the difference between local state and what the server has. Runs at
 * most one pass at a time; changes during a pass trigger another one.
 */
function createSync(onResult: (error: unknown | null) => void) {
  let snapshot: SyncSnapshot = {
    conversations: [],
    activeId: null,
    streamingMessageId: null,
    loaded: new Set(),
  };
  /** What the server has; updated as writes succeed. */
  const saved = new Map<string, Saved>();
  const savedActive = { current: null as string | null };
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let again = false;

  async function pass() {
    const { conversations, activeId, streamingMessageId: streaming, loaded } = snapshot;

    for (const c of conversations) {
      const isStreaming = c.messages.some((m) => m.id === streaming);
      const stored: StoredMessage[] = c.messages
        .map((m, position) => ({ ...m, position }))
        .filter((m) => m.id !== streaming);
      const prev = saved.get(c.id);

      if (!prev) {
        await createConversation(
          { id: c.id, title: c.title, createdAt: c.createdAt, updatedAt: c.updatedAt },
          stored,
        );
        saved.set(c.id, {
          title: c.title,
          updatedAt: c.updatedAt,
          messages: new Map(stored.map((m) => [m.id, c.messages[m.position]])),
        });
        continue;
      }

      if (prev.messages && loaded.has(c.id)) {
        const known = prev.messages;
        const upserts = stored.filter((m) => known.get(m.id) !== c.messages[m.position]);
        const keep = new Set(c.messages.map((m) => m.id));
        const deletes = [...known.keys()].filter((id) => !keep.has(id));
        if (upserts.length > 0 || deletes.length > 0) {
          await saveMessages(c.id, { upserts, deletes, updatedAt: c.updatedAt });
          for (const m of upserts) known.set(m.id, c.messages[m.position]);
          for (const id of deletes) known.delete(id);
          prev.updatedAt = c.updatedAt;
        }
      }

      // While a reply streams, `updatedAt` moves on every chunk; save it at the end.
      if (prev.title !== c.title || (prev.updatedAt !== c.updatedAt && !isStreaming)) {
        await updateConversation(c.id, { title: c.title, updatedAt: c.updatedAt });
        prev.title = c.title;
        prev.updatedAt = c.updatedAt;
      }
    }

    const live = new Set(conversations.map((c) => c.id));
    for (const id of [...saved.keys()]) {
      if (live.has(id)) continue;
      await deleteConversation(id);
      saved.delete(id);
    }

    if (activeId !== savedActive.current) {
      await saveActiveConversation(activeId);
      savedActive.current = activeId;
    }
  }

  async function run() {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      await pass();
      onResult(null);
    } catch (e) {
      // Nothing was marked saved, so the next change retries it.
      onResult(e);
    } finally {
      running = false;
      if (again) {
        again = false;
        void run();
      }
    }
  }

  return {
    saved,
    /** Records what was loaded from the server. */
    reset(conversations: ConversationMeta[], activeId: string | null) {
      saved.clear();
      for (const c of conversations) {
        saved.set(c.id, { title: c.title, updatedAt: c.updatedAt, messages: null });
      }
      savedActive.current = activeId;
    },
    update(next: SyncSnapshot) {
      snapshot = next;
    },
    /** Throttled, not debounced: a streaming reply changes state constantly. */
    schedule() {
      timer ??= setTimeout(() => {
        timer = null;
        void run();
      }, SYNC_DELAY_MS);
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

/**
 * Conversations stored in Supabase (through `/api/data/*`). The UI edits local
 * state as before; a background sync writes what changed. Changed messages are
 * found by object identity, since every update replaces only the messages it
 * touches. `streamingMessageId` is held back until its reply has finished.
 */
export function useConversations({
  streamingMessageId = null,
}: { streamingMessageId?: string | null } = {}) {
  const [state, setState] = useState<State>({ conversations: [], activeId: null });
  const [hydrated, setHydrated] = useState(false);
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(new Set());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const fetchingRef = useRef(new Set<string>());
  const [sync] = useState(() =>
    createSync((e) => setSyncError(e === null ? null : errorMessage(e))),
  );

  /* ---------------------------------- load ---------------------------------- */

  useEffect(() => {
    let cancelled = false;
    ensureLocalImport()
      .then(fetchConversations)
      .then(({ conversations, activeId }) => {
        if (cancelled) return;
        sync.reset(conversations, activeId);
        const ids = new Set(conversations.map((c) => c.id));
        setState((s) => ({
          // Keep a chat started while loading.
          conversations: [
            ...s.conversations.filter((c) => !ids.has(c.id)),
            ...conversations.map((c) => ({ ...c, messages: [] })),
          ],
          activeId: s.activeId ?? activeId ?? conversations[0]?.id ?? null,
        }));
      })
      .catch((e) => !cancelled && setLoadError(errorMessage(e)))
      .finally(() => !cancelled && setHydrated(true));
    return () => {
      cancelled = true;
    };
  }, [sync]);

  // Fetch the open conversation's messages the first time it is shown.
  const activeId = state.activeId;
  useEffect(() => {
    if (!hydrated || !activeId || loaded.has(activeId)) return;
    // Chats created here are marked loaded by `create`, so this is a stored one.
    const saved = sync.saved.get(activeId);
    if (!saved || fetchingRef.current.has(activeId)) return;
    fetchingRef.current.add(activeId);
    fetchMessages(activeId)
      .then((messages) => {
        saved.messages = new Map(messages.map((m) => [m.id, m]));
        setState((s) => ({
          ...s,
          conversations: s.conversations.map((c) =>
            c.id === activeId ? { ...c, messages: [...messages, ...c.messages] } : c,
          ),
        }));
        setLoaded((prev) => new Set(prev).add(activeId));
      })
      .catch((e) => setLoadError(errorMessage(e)))
      .finally(() => fetchingRef.current.delete(activeId));
  }, [hydrated, activeId, loaded, sync]);

  /* ---------------------------------- sync ---------------------------------- */

  useEffect(() => {
    sync.update({ ...state, streamingMessageId, loaded });
    if (hydrated && !loadError) sync.schedule();
  }, [state, streamingMessageId, loaded, hydrated, loadError, sync]);

  useEffect(() => () => sync.cancel(), [sync]);

  /* -------------------------------- mutations ------------------------------- */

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
    setLoaded((prev) => new Set(prev).add(conversation.id));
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
    /** The open conversation's messages are still being fetched. */
    loadingMessages: activeId !== null && !loaded.has(activeId),
    /** Loading or saving failed; shown so changes aren't silently lost. */
    error: loadError ?? syncError,
    conversations,
    activeId,
    active: state.conversations.find((c) => c.id === activeId) ?? null,
    select,
    create,
    updateMessages,
    rename,
    remove,
  };
}
