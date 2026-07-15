"use client";

import Link from "next/link";
import { RotateCw, ServerCog, Wrench } from "lucide-react";

import { StatusDot, STATUS_LABEL } from "@/components/inspector/server-view";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ChatMcpConnection } from "@/hooks/use-chat-mcp";
import type { McpServer } from "@/lib/mcp/types";
import { cn } from "@/lib/utils";

type McpToolsMenuProps = {
  servers: McpServer[];
  enabled: string[];
  connections: Record<string, ChatMcpConnection>;
  toolCount: number;
  /** Loading or saving the server list failed. */
  error?: string | null;
  onToggle: (id: string, on: boolean) => void;
  onRetry: (id: string) => void;
  onOpen: () => void;
};

/** Picks which MCP servers' tools the model may call in this chat. */
export function McpToolsMenu({
  servers,
  enabled,
  connections,
  toolCount,
  error,
  onToggle,
  onRetry,
  onOpen,
}: McpToolsMenuProps) {
  return (
    <DropdownMenu onOpenChange={(open) => open && onOpen()}>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="icon-lg"
            aria-label={`MCP 도구 (${toolCount}개 사용 가능)`}
            className="relative shrink-0"
          />
        }
      >
        <Wrench />
        {toolCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground tabular-nums">
            {toolCount}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-80">
        <DropdownMenuGroup>
          <DropdownMenuLabel>MCP 서버 도구</DropdownMenuLabel>
          {error && (
            <p role="alert" className="px-1.5 py-2 text-xs text-destructive">
              {error}
            </p>
          )}
          {servers.length === 0 && !error && (
            <p className="px-1.5 py-2 text-xs text-muted-foreground">
              등록된 MCP 서버가 없습니다. Inspector에서 서버를 추가하세요.
            </p>
          )}
          {servers.map((server) => {
            const on = enabled.includes(server.id);
            const c = connections[server.id];
            const status = on ? (c?.status ?? "connecting") : "disconnected";
            return (
              <DropdownMenuCheckboxItem
                key={server.id}
                checked={on}
                closeOnClick={false}
                onCheckedChange={(checked) => onToggle(server.id, checked)}
                className="items-start py-1.5"
              >
                <StatusDot status={status} />
                <div className="-mt-1 flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate font-medium">{server.name}</span>
                  <span
                    className={cn(
                      "line-clamp-2 text-xs text-muted-foreground",
                      status === "error" && "text-destructive",
                    )}
                    title={status === "error" ? c?.error : undefined}
                  >
                    {status === "connected"
                      ? `도구 ${c.tools.length}개`
                      : status === "error"
                        ? (c?.error?.split("\n")[0] ?? STATUS_LABEL.error)
                        : STATUS_LABEL[status]}
                  </span>
                  {status === "connected" && c.tools.length > 0 && (
                    <span className="line-clamp-2 font-mono text-[11px] text-muted-foreground/80">
                      {c.tools.map((t) => t.name).join(", ")}
                    </span>
                  )}
                </div>
              </DropdownMenuCheckboxItem>
            );
          })}
        </DropdownMenuGroup>
        {servers.some((s) => enabled.includes(s.id) && connections[s.id]?.status === "error") && (
          <DropdownMenuItem
            closeOnClick={false}
            onClick={() => {
              for (const s of servers) {
                if (enabled.includes(s.id) && connections[s.id]?.status === "error") onRetry(s.id);
              }
            }}
          >
            <RotateCw />
            오류난 서버 다시 연결
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link href="/inspector" />}>
          <ServerCog />
          Inspector에서 서버 관리
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
