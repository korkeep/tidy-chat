import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

// Server-only Supabase client. It uses the secret key, which bypasses RLS, so
// it must never reach the browser; the browser goes through `/api/data/*`.

const store = globalThis as typeof globalThis & {
  __supabaseAdmin?: SupabaseClient<Database>;
};

export function supabaseAdmin(): SupabaseClient<Database> {
  if (store.__supabaseAdmin) return store.__supabaseAdmin;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) {
    throw new Error(
      "Supabase 설정이 없습니다. .env.local에 NEXT_PUBLIC_SUPABASE_URL과 SUPABASE_SECRET_KEY를 추가하세요.",
    );
  }
  store.__supabaseAdmin = createClient<Database>(url, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  return store.__supabaseAdmin;
}
