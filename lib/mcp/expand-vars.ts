// `${VAR}` / `${VAR:-default}` substitution in server configs, the same
// syntax Claude Code's `.mcp.json` uses. Resolved on the Next.js server from
// its own environment (`.env.local`), so secrets never have to be stored in
// the browser. Server-only: reads process.env.

import type { KeyValue, McpServer } from "@/lib/mcp/types";

const PATTERN = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g;

export type ExpandResult = {
  server: McpServer;
  /** `${VAR}` references with no value and no default: connecting would fail. */
  missing: string[];
  /** References that resolved to an empty string (e.g. `${VAR:-}` while VAR is unset). */
  empty: string[];
};

export function expandServerVars(
  server: McpServer,
  env: Record<string, string | undefined> = process.env,
): ExpandResult {
  const missing = new Set<string>();
  const empty = new Set<string>();

  const expand = (text: string) =>
    text.replace(PATTERN, (_, name: string, fallback: string | undefined) => {
      const value = env[name];
      if (value !== undefined && value !== "") return value;
      if (fallback === undefined) {
        missing.add(name);
        return "";
      }
      if (fallback === "") empty.add(name);
      return fallback;
    });
  const expandPairs = (pairs: KeyValue[]) =>
    pairs.map((p) => ({ key: p.key, value: expand(p.value) }));

  const resolved: McpServer =
    server.transport === "stdio"
      ? {
          ...server,
          command: expand(server.command),
          args: server.args.map(expand),
          env: expandPairs(server.env),
        }
      : { ...server, url: expand(server.url), headers: expandPairs(server.headers) };

  return { server: resolved, missing: [...missing], empty: [...empty] };
}
