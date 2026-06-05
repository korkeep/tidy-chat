import "server-only";

import type {
  ChatMessage,
  ConversationMeta,
  MessagePart,
  StoredMessage,
} from "@/lib/chat";
import { deleteConversationAssets } from "@/lib/db/assets";
import { HttpError, isUuid, requireUuid } from "@/lib/db/http";
import type { Json } from "@/lib/supabase/database.types";
import { supabaseAdmin } from "@/lib/supabase/server";

const ACTIVE_KEY = "active_conversation_id";

/** supabase-js returns errors instead of throwing. */
export function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(`Supabase: ${result.error.message}`);
  return result.data;
}

const iso = (ms: number) => new Date(ms).toISOString();

/* ------------------------------- validation ------------------------------- */

function isMessage(v: unknown): v is StoredMessage {
  if (!v || typeof v !== "object") return false;
  const m = v as Record<string, unknown>;
  return (
    isUuid(m.id) &&
    (m.role === "user" || m.role === "assistant") &&
    typeof m.content === "string" &&
    (m.parts === undefined || Array.isArray(m.parts)) &&
    Number.isInteger(m.position)
  );
}

export function parseMessages(v: unknown): StoredMessage[] {
  if (!Array.isArray(v) || !v.every(isMessage)) {
    throw new HttpError("messages 형식이 올바르지 않습니다.", 400);
  }
  return v;
}

export function parseMeta(v: unknown): ConversationMeta {
  const c = (v ?? {}) as Record<string, unknown>;
  if (
    !isUuid(c.id) ||
    typeof c.title !== "string" ||
    typeof c.createdAt !== "number" ||
    typeof c.updatedAt !== "number"
  ) {
    throw new HttpError("대화 형식이 올바르지 않습니다.", 400);
  }
  return { id: c.id, title: c.title, createdAt: c.createdAt, updatedAt: c.updatedAt };
}

export function parseTime(v: unknown, what: string) {
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new HttpError(`${what}는 숫자(ms)여야 합니다.`, 400);
  }
  return v;
}

/* --------------------------------- queries -------------------------------- */

export async function listConversations(): Promise<{
  conversations: ConversationMeta[];
  activeId: string | null;
}> {
  const db = supabaseAdmin();
  const [rows, active] = await Promise.all([
    db
      .from("conversations")
      .select("id, title, created_at, updated_at")
      .order("updated_at", { ascending: false })
      .then((r) => check(r) ?? []),
    db.from("app_settings").select("value").eq("key", ACTIVE_KEY).maybeSingle().then(check),
  ]);
  const conversations = rows.map((r) => ({
    id: r.id,
    title: r.title,
    createdAt: Date.parse(r.created_at),
    updatedAt: Date.parse(r.updated_at),
  }));
  const activeId =
    typeof active?.value === "string" && conversations.some((c) => c.id === active.value)
      ? active.value
      : null;
  return { conversations, activeId };
}

export async function getMessages(conversationId: string): Promise<ChatMessage[]> {
  const rows = check(
    await supabaseAdmin()
      .from("messages")
      .select("id, role, content, parts")
      .eq("conversation_id", requireUuid(conversationId))
      .order("position")
      .order("created_at"),
  ) ?? [];
  return rows.map((r) => ({
    id: r.id,
    role: r.role as ChatMessage["role"],
    content: r.content,
    ...(r.parts !== null && { parts: r.parts as MessagePart[] }),
  }));
}

function toMessageRows(conversationId: string, messages: StoredMessage[]) {
  return messages.map((m) => ({
    id: m.id,
    conversation_id: conversationId,
    position: m.position,
    role: m.role,
    content: m.content,
    parts: (m.parts ?? null) as Json | null,
  }));
}

export async function createConversation(meta: ConversationMeta, messages: StoredMessage[]) {
  const db = supabaseAdmin();
  check(
    await db.from("conversations").upsert({
      id: meta.id,
      title: meta.title,
      created_at: iso(meta.createdAt),
      updated_at: iso(meta.updatedAt),
    }),
  );
  if (messages.length > 0) {
    check(await db.from("messages").upsert(toMessageRows(meta.id, messages)));
  }
}

export async function updateConversation(
  id: string,
  patch: { title?: string; updatedAt?: number },
) {
  const update: { title?: string; updated_at?: string } = {};
  if (patch.title !== undefined) update.title = patch.title;
  if (patch.updatedAt !== undefined) update.updated_at = iso(patch.updatedAt);
  const rows = check(
    await supabaseAdmin().from("conversations").update(update).eq("id", id).select("id"),
  ) ?? [];
  if (rows.length === 0) throw new HttpError("대화를 찾을 수 없습니다.", 404);
}

export async function deleteConversation(id: string) {
  // Messages go with it (on delete cascade); stored tool media is removed here.
  check(await supabaseAdmin().from("conversations").delete().eq("id", id));
  await deleteConversationAssets(id).catch((e) =>
    console.warn(`Failed to delete media of conversation ${id}`, e),
  );
}

/** Upserts changed messages and deletes removed ones in one conversation. */
export async function saveMessages(
  conversationId: string,
  upserts: StoredMessage[],
  deletes: string[],
  updatedAt: number,
) {
  const db = supabaseAdmin();
  if (upserts.length > 0) {
    check(await db.from("messages").upsert(toMessageRows(conversationId, upserts)));
  }
  if (deletes.length > 0) {
    check(
      await db
        .from("messages")
        .delete()
        .eq("conversation_id", conversationId)
        .in("id", deletes),
    );
  }
  await updateConversation(conversationId, { updatedAt });
}

export async function setActiveConversation(id: string | null) {
  const settings = supabaseAdmin().from("app_settings");
  // `value` is NOT NULL, so "no conversation open" is the row's absence.
  check(
    await (id === null
      ? settings.delete().eq("key", ACTIVE_KEY)
      : settings.upsert({ key: ACTIVE_KEY, value: id, updated_at: new Date().toISOString() })),
  );
}

/** One-time import of localStorage conversations; existing rows are kept. */
export async function importConversations(
  items: { meta: ConversationMeta; messages: StoredMessage[] }[],
) {
  const db = supabaseAdmin();
  if (items.length === 0) return 0;
  check(
    await db.from("conversations").upsert(
      items.map(({ meta }) => ({
        id: meta.id,
        title: meta.title,
        created_at: iso(meta.createdAt),
        updated_at: iso(meta.updatedAt),
      })),
      { ignoreDuplicates: true },
    ),
  );
  const rows = items.flatMap(({ meta, messages }) => toMessageRows(meta.id, messages));
  if (rows.length > 0) {
    check(await db.from("messages").upsert(rows, { ignoreDuplicates: true }));
  }
  return items.length;
}
