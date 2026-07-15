import "server-only";

import { check } from "@/lib/db/conversations";
import { HttpError, isUuid } from "@/lib/db/http";
import { inspectorEnabled, parseServer } from "@/lib/mcp/api-guard";
import type { KeyValue, McpServer } from "@/lib/mcp/types";
import type { Database, Json } from "@/lib/supabase/database.types";
import { supabaseAdmin } from "@/lib/supabase/server";

type Row = Database["public"]["Tables"]["mcp_servers"]["Row"];
type Insert = Database["public"]["Tables"]["mcp_servers"]["Insert"];

/**
 * Server configs hold commands the Next.js server will run and often tokens,
 * so they are only served while the MCP API itself is enabled.
 */
export function checkMcpStoreAccess() {
  if (!inspectorEnabled()) {
    throw new HttpError(
      "MCP 서버 설정은 MCP API가 켜져 있을 때만 사용할 수 있습니다. (MCP_INSPECTOR_ENABLED=true 필요)",
      403,
    );
  }
}

export function parseServers(v: unknown): McpServer[] {
  if (!Array.isArray(v)) throw new HttpError("servers는 배열이어야 합니다.", 400);
  return v.map((raw) => {
    const server = parseServer(raw);
    if (!isUuid(server.id)) throw new HttpError("서버 id가 올바른 UUID가 아닙니다.", 400);
    return server;
  });
}

export function parseIds(v: unknown): string[] {
  if (!Array.isArray(v) || !v.every(isUuid)) {
    throw new HttpError("ids는 UUID 배열이어야 합니다.", 400);
  }
  return v;
}

function toKeyValues(v: Json): KeyValue[] {
  return Array.isArray(v)
    ? v.flatMap((kv) =>
        kv && typeof kv === "object" && !Array.isArray(kv)
          ? [{ key: String(kv.key ?? ""), value: String(kv.value ?? "") }]
          : [],
      )
    : [];
}

function fromRow(r: Row): McpServer {
  const settings = {
    ...(r.protocol && { protocol: r.protocol as McpServer["protocol"] }),
    ...(r.timeout_ms !== null && { timeoutMs: r.timeout_ms }),
    ...(r.roots && { roots: r.roots }),
  };
  return r.transport === "stdio"
    ? {
        id: r.id,
        name: r.name,
        transport: "stdio",
        command: r.command ?? "",
        args: r.args,
        env: toKeyValues(r.env),
        ...settings,
      }
    : {
        id: r.id,
        name: r.name,
        transport: "http",
        url: r.url ?? "",
        headers: toKeyValues(r.headers),
        ...settings,
      };
}

/** Config columns only: `chat_enabled` is left as stored. */
function toRow(s: McpServer, position: number): Insert {
  const stdio = s.transport === "stdio";
  return {
    id: s.id,
    position,
    name: s.name,
    transport: s.transport,
    command: stdio ? s.command : null,
    args: stdio ? s.args : [],
    env: stdio ? s.env : [],
    url: stdio ? null : s.url,
    headers: stdio ? [] : s.headers,
    protocol: s.protocol ?? null,
    timeout_ms: s.timeoutMs ?? null,
    roots: s.roots?.length ? s.roots : null,
    updated_at: new Date().toISOString(),
  };
}

export async function listServers(): Promise<{ servers: McpServer[]; chatEnabled: string[] }> {
  const rows = check(
    await supabaseAdmin().from("mcp_servers").select("*").order("position").order("created_at"),
  ) ?? [];
  return {
    servers: rows.map(fromRow),
    chatEnabled: rows.filter((r) => r.chat_enabled).map((r) => r.id),
  };
}

/** Makes the stored list match `servers` (order included). */
export async function replaceServers(servers: McpServer[]) {
  const db = supabaseAdmin();
  if (servers.length > 0) {
    check(await db.from("mcp_servers").upsert(servers.map((s, i) => toRow(s, i))));
  }
  const keep = servers.map((s) => s.id);
  const del = db.from("mcp_servers").delete();
  check(
    await (keep.length > 0
      ? del.not("id", "in", `(${keep.join(",")})`)
      : del.not("id", "is", null)),
  );
}

export async function setChatEnabled(ids: string[]) {
  const db = supabaseAdmin();
  check(await db.from("mcp_servers").update({ chat_enabled: false }).eq("chat_enabled", true));
  if (ids.length > 0) {
    check(await db.from("mcp_servers").update({ chat_enabled: true }).in("id", ids));
  }
}

/** One-time import of localStorage servers; existing rows are kept. */
export async function importServers(servers: McpServer[], chatEnabled: string[]) {
  if (servers.length === 0) return 0;
  check(
    await supabaseAdmin()
      .from("mcp_servers")
      .upsert(
        servers.map((s, i) => ({ ...toRow(s, i), chat_enabled: chatEnabled.includes(s.id) })),
        { ignoreDuplicates: true },
      ),
  );
  return servers.length;
}
