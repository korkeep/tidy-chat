import type { Metadata } from "next";

import { Inspector } from "@/components/inspector/inspector";

export const metadata: Metadata = {
  title: "MCP Inspector · tidy-chat",
  description: "MCP 서버를 연결하고 Tools, Resources, Prompts를 테스트합니다.",
};

export default function InspectorPage() {
  return <Inspector />;
}
