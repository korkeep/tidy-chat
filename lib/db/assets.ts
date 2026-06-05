import "server-only";

import { supabaseAdmin } from "@/lib/supabase/server";

// Media returned by MCP tools during a chat reply, kept in the private
// `chat-assets` Storage bucket as <conversation_id>/<uuid>.<ext>. The browser
// loads them through GET /api/data/assets/<conversation_id>/<file>.

const BUCKET = "chat-assets";
export const ASSET_URL_PREFIX = "/api/data/assets/";

const EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/ogg": "ogg",
  "audio/webm": "webm",
};

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PATH = new RegExp(`^(${UUID})/(${UUID})\\.(${Object.values(EXTENSIONS).join("|")})$`, "i");

export function isStorableMedia(mimeType: string) {
  return mimeType in EXTENSIONS;
}

/** Uploads base64 media and returns the same-origin URL that serves it. */
export async function uploadAsset(
  conversationId: string,
  mimeType: string,
  base64: string,
): Promise<string> {
  const ext = EXTENSIONS[mimeType];
  if (!ext) throw new Error(`저장할 수 없는 형식입니다: ${mimeType}`);
  const path = `${conversationId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabaseAdmin()
    .storage.from(BUCKET)
    .upload(path, Buffer.from(base64, "base64"), {
      contentType: mimeType,
      cacheControl: "31536000",
      upsert: false,
    });
  if (error) throw new Error(`Supabase Storage: ${error.message}`);
  return ASSET_URL_PREFIX + path;
}

/** `null` when the path is not one this app creates. */
export function parseAssetPath(segments: string[]): string | null {
  const path = segments.join("/");
  return PATH.test(path) ? path : null;
}

export async function downloadAsset(path: string): Promise<Blob | null> {
  const { data, error } = await supabaseAdmin().storage.from(BUCKET).download(path);
  if (error) return null;
  return data;
}

/** Removes every file stored for a conversation. */
export async function deleteConversationAssets(conversationId: string) {
  const storage = supabaseAdmin().storage.from(BUCKET);
  for (;;) {
    const { data, error } = await storage.list(conversationId, { limit: 100 });
    if (error) throw new Error(`Supabase Storage: ${error.message}`);
    if (!data || data.length === 0) return;
    const { error: removeError } = await storage.remove(
      data.map((f) => `${conversationId}/${f.name}`),
    );
    if (removeError) throw new Error(`Supabase Storage: ${removeError.message}`);
    if (data.length < 100) return;
  }
}
