import type { HttpConfig, StdioConfig } from "@/lib/mcp/types";

/** Servers offered by the "샘플 서버 추가" button on the empty screen. */
export const SAMPLE_SERVERS: ({ name: string } & (StdioConfig | HttpConfig))[] = [
  {
    // Reference server that exercises every MCP feature (tools, resources, prompts).
    name: "everything",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-everything"],
    env: [],
  },
  {
    name: "filesystem",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-filesystem", "."],
    env: [],
  },
  {
    // Start it first: npx -y @modelcontextprotocol/server-everything streamableHttp
    name: "everything-http",
    transport: "http",
    url: "http://localhost:3001/mcp",
    headers: [],
  },
];
