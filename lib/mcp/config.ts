import type { InspectorSettings, KeyValue, McpServer } from "@/lib/mcp/types";

// Import/export uses the widely shared `mcpServers` format
// (Claude Desktop, Cursor, VS Code, MCP Inspector):
// { "mcpServers": { "<name>": { "command", "args", "env" } | { "type": "http", "url", "headers" } } }
// Inspector-only settings (protocol era, timeout, roots) ride along under an
// optional "x-inspector" key that other clients ignore.

const SETTINGS_KEY = "x-inspector";

type StdioEntry = {
  [SETTINGS_KEY]?: InspectorSettings;
  type?: "stdio";
  command: string;
  args?: string[];
  env?: Record<string, string>;
};

type HttpEntry = {
  [SETTINGS_KEY]?: InspectorSettings;
  type: "http" | "streamable-http" | "streamableHttp";
  url: string;
  headers?: Record<string, string>;
};

export type McpConfigFile = {
  mcpServers: Record<string, StdioEntry | HttpEntry>;
};

const STORAGE_KEY = "tidy-chat:mcp-servers";

function toRecord(pairs: KeyValue[]): Record<string, string> | undefined {
  const entries = pairs.filter((p) => p.key.trim()).map((p) => [p.key.trim(), p.value]);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function toPairs(record: unknown): KeyValue[] {
  if (!record || typeof record !== "object") return [];
  return Object.entries(record as Record<string, unknown>).map(([key, value]) => ({
    key,
    value: String(value),
  }));
}

/** Non-default Inspector settings, or undefined when everything is default. */
function settingsOf(s: InspectorSettings): InspectorSettings | undefined {
  const out: InspectorSettings = {};
  if (s.protocol && s.protocol !== "auto") out.protocol = s.protocol;
  if (s.timeoutMs) out.timeoutMs = s.timeoutMs;
  if (s.roots?.length) out.roots = s.roots;
  return Object.keys(out).length ? out : undefined;
}

function readSettings(raw: unknown): InspectorSettings {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  return {
    protocol:
      r.protocol === "legacy" || r.protocol === "modern" || r.protocol === "auto"
        ? r.protocol
        : undefined,
    timeoutMs: typeof r.timeoutMs === "number" ? r.timeoutMs : undefined,
    roots: Array.isArray(r.roots)
      ? r.roots.map(String).filter((u) => u.startsWith("file://"))
      : undefined,
  };
}

export function serversToConfig(servers: McpServer[]): McpConfigFile {
  const mcpServers: McpConfigFile["mcpServers"] = {};
  for (const s of servers) {
    const settings = settingsOf(s);
    mcpServers[s.name] = {
      ...(s.transport === "stdio"
        ? { command: s.command, args: s.args, env: toRecord(s.env) }
        : { type: "http" as const, url: s.url, headers: toRecord(s.headers) }),
      ...(settings && { [SETTINGS_KEY]: settings }),
    };
  }
  return { mcpServers };
}

export type ParseResult =
  | { ok: true; servers: McpServer[] }
  | { ok: false; error: string };

/** Parses `mcpServers` JSON. Accepts either the wrapped object or the bare map. */
export function parseConfig(text: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { ok: false, error: `JSON 파싱 오류: ${(e as Error).message}` };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, error: "최상위 값은 객체여야 합니다." };
  }

  const root = data as Record<string, unknown>;
  const map = (root.mcpServers ?? root) as Record<string, unknown>;
  if (!map || typeof map !== "object" || Array.isArray(map)) {
    return { ok: false, error: "`mcpServers` 객체를 찾을 수 없습니다." };
  }

  const servers: McpServer[] = [];
  for (const [name, raw] of Object.entries(map)) {
    if (!raw || typeof raw !== "object") {
      return { ok: false, error: `"${name}": 서버 설정은 객체여야 합니다.` };
    }
    const entry = raw as Record<string, unknown>;
    const settings = readSettings(entry[SETTINGS_KEY]);
    if (typeof entry.url === "string") {
      servers.push({
        ...settings,
        id: crypto.randomUUID(),
        name,
        transport: "http",
        url: entry.url,
        headers: toPairs(entry.headers),
      });
    } else if (typeof entry.command === "string") {
      servers.push({
        ...settings,
        id: crypto.randomUUID(),
        name,
        transport: "stdio",
        command: entry.command,
        args: Array.isArray(entry.args) ? entry.args.map(String) : [],
        env: toPairs(entry.env),
      });
    } else {
      return { ok: false, error: `"${name}": \`command\` 또는 \`url\`이 필요합니다.` };
    }
  }

  if (servers.length === 0) return { ok: false, error: "가져올 서버가 없습니다." };
  return { ok: true, servers };
}

export function loadServers(): McpServer[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as McpServer[]) : [];
  } catch {
    return [];
  }
}

export function saveServers(servers: McpServer[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(servers));
  } catch {
    // Storage full or disabled; the list just won't persist.
  }
}
