"use client";

import { useEffect, useState } from "react";
import {
  Bell,
  FileJson,
  Globe,
  History,
  Info,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plug,
  PlugZap,
  Plus,
  RefreshCw,
  ServerCog,
  Terminal,
  Trash2,
} from "lucide-react";

import { JsonView } from "@/components/inspector/json-view";
import { NotificationsPanel } from "@/components/inspector/notifications-panel";
import { PromptsPanel, ResourcesPanel, ToolsPanel } from "@/components/inspector/panels";
import { ServerInfoPanel } from "@/components/inspector/server-info-panel";
import {
  SessionProvider,
  type ProgressInfo,
  type SessionApi,
} from "@/components/inspector/session-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { LogLevel, SessionEvent } from "@/lib/mcp/events";
import type {
  ConnectionStatus,
  HistoryEntry,
  McpServer,
  ServerCapabilities,
} from "@/lib/mcp/types";
import { cn } from "@/lib/utils";

/** Browser-side state of one server's connection. */
export type Connection = {
  status: ConnectionStatus;
  /** Id of the session held by `/api/mcp/*`, once connected. */
  sessionId?: string;
  /** Identifies the in-flight connect attempt. */
  attempt?: string;
  capabilities?: ServerCapabilities;
  error?: string;
  /** Notifications shown in the Notifications tab (newest last). */
  events: SessionEvent[];
  /** Highest event seq the person has seen in the Notifications tab. */
  seenSeq: number;
  progress: Record<string, ProgressInfo>;
  subscriptions: string[];
  resourceUpdates: Record<string, number>;
  logLevel?: LogLevel;
};

export const EMPTY_CONNECTION: Connection = {
  status: "disconnected",
  events: [],
  seenSeq: 0,
  progress: {},
  subscriptions: [],
  resourceUpdates: {},
};

export const STATUS_LABEL: Record<ConnectionStatus, string> = {
  disconnected: "연결 안 됨",
  connecting: "연결 중",
  connected: "연결됨",
  error: "오류",
};

export function StatusDot({ status }: { status: ConnectionStatus }) {
  return (
    <span
      aria-label={STATUS_LABEL[status]}
      className={cn(
        "size-2 shrink-0 rounded-full",
        status === "connected" && "bg-emerald-500",
        status === "connecting" && "animate-pulse bg-amber-500",
        status === "error" && "bg-destructive",
        status === "disconnected" && "bg-muted-foreground/40",
      )}
    />
  );
}

type ServerViewProps = {
  server: McpServer;
  connection: Connection;
  history: HistoryEntry[];
  session: SessionApi;
  onConnect: () => void;
  onDisconnect: () => void;
  onRefresh: () => Promise<void>;
  onEdit: () => void;
  onDelete: () => void;
  onClearHistory: () => void;
  onClearEvents: () => void;
  onSeen: () => void;
  onSetLogLevel: (level: LogLevel) => Promise<void>;
};

export function ServerView({
  server,
  connection,
  history,
  session,
  onConnect,
  onDisconnect,
  onRefresh,
  onEdit,
  onDelete,
  onClearHistory,
  onClearEvents,
  onSeen,
  onSetLogLevel,
}: ServerViewProps) {
  const { status, capabilities, error } = connection;
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState("tools");
  const endpoint =
    server.transport === "stdio" ? [server.command, ...server.args].join(" ") : server.url;
  const unread = connection.events.filter((e) => e.seq > connection.seenSeq).length;

  // Anything that arrives while the Notifications tab is open counts as seen.
  const lastSeq = connection.events.at(-1)?.seq ?? 0;
  useEffect(() => {
    if (tab === "notifications" && lastSeq > connection.seenSeq) onSeen();
  }, [tab, lastSeq, connection.seenSeq, onSeen]);

  const canSetLevel =
    capabilities?.era === "modern" || Boolean(capabilities?.declared.logging);

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-center gap-2">
            <h2 className="truncate font-semibold">{server.name}</h2>
            <Badge variant="outline">
              {server.transport === "stdio" ? <Terminal /> : <Globe />}
              {server.transport === "stdio" ? "STDIO" : "Streamable HTTP"}
            </Badge>
            <Badge variant={status === "error" ? "destructive" : "secondary"}>
              <StatusDot status={status} />
              {STATUS_LABEL[status]}
            </Badge>
          </div>
          <code className="truncate font-mono text-xs text-muted-foreground" title={endpoint}>
            {endpoint}
          </code>
        </div>

        {status === "connected" ? (
          <Button variant="outline" onClick={onDisconnect}>
            <Plug />
            연결 해제
          </Button>
        ) : (
          <Button onClick={onConnect} disabled={status === "connecting"}>
            {status === "connecting" ? <Loader2 className="animate-spin" /> : <PlugZap />}
            {status === "connecting" ? "연결 중..." : status === "error" ? "다시 연결" : "연결"}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="ghost" size="icon" aria-label="서버 메뉴" />}
          >
            <MoreHorizontal />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-36">
            <DropdownMenuItem onClick={onEdit}>
              <Pencil />
              편집
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={onDelete}>
              <Trash2 />
              삭제
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {status === "connected" && capabilities ? (
        <SessionProvider value={session}>
          <Tabs value={tab} onValueChange={(v) => setTab(String(v))} className="min-h-0 flex-1 gap-0">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
              <TabsList className="max-w-full overflow-x-auto">
                <TabsTrigger value="tools">
                  Tools <CountBadge n={capabilities.tools.length} />
                </TabsTrigger>
                <TabsTrigger value="resources">
                  Resources{" "}
                  <CountBadge
                    n={capabilities.resources.length + capabilities.resourceTemplates.length}
                  />
                </TabsTrigger>
                <TabsTrigger value="prompts">
                  Prompts <CountBadge n={capabilities.prompts.length} />
                </TabsTrigger>
                <TabsTrigger value="notifications">
                  <Bell />
                  알림
                  {unread > 0 && tab !== "notifications" ? (
                    <Badge className="h-4 px-1.5 tabular-nums">{unread > 99 ? "99+" : unread}</Badge>
                  ) : (
                    <CountBadge n={connection.events.length} />
                  )}
                </TabsTrigger>
                <TabsTrigger value="history">
                  <History />
                  History <CountBadge n={history.length} />
                </TabsTrigger>
                <TabsTrigger value="server">
                  <Info />
                  Server
                </TabsTrigger>
              </TabsList>
              <div className="flex items-center gap-1">
                <span className="text-xs text-muted-foreground">
                  {capabilities.serverInfo.name} v{capabilities.serverInfo.version} ·{" "}
                  {capabilities.protocolVersion}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="목록 새로고침"
                  title="Tools / Resources / Prompts 다시 불러오기"
                  disabled={refreshing}
                  onClick={async () => {
                    setRefreshing(true);
                    await onRefresh();
                    setRefreshing(false);
                  }}
                >
                  <RefreshCw className={cn(refreshing && "animate-spin")} />
                </Button>
              </div>
            </div>
            <TabsContent value="tools" className="flex min-h-0 flex-col">
              <ToolsPanel tools={capabilities.tools} />
            </TabsContent>
            <TabsContent value="resources" className="flex min-h-0 flex-col">
              <ResourcesPanel
                resources={capabilities.resources}
                templates={capabilities.resourceTemplates}
              />
            </TabsContent>
            <TabsContent value="prompts" className="flex min-h-0 flex-col">
              <PromptsPanel prompts={capabilities.prompts} />
            </TabsContent>
            <TabsContent value="notifications" className="min-h-0 overflow-y-auto">
              <NotificationsPanel
                events={connection.events}
                logLevel={connection.logLevel}
                canSetLevel={canSetLevel}
                onSetLevel={onSetLogLevel}
                onClear={onClearEvents}
              />
            </TabsContent>
            <TabsContent value="history" className="min-h-0 overflow-y-auto">
              <HistoryList entries={history} onClear={onClearHistory} />
            </TabsContent>
            <TabsContent value="server" className="min-h-0 overflow-y-auto">
              <ServerInfoPanel capabilities={capabilities} roots={server.roots ?? []} />
            </TabsContent>
          </Tabs>
        </SessionProvider>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <PlugZap className="size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            {status === "connecting"
              ? "서버에 연결하는 중입니다..."
              : "서버에 연결하면 Tools, Resources, Prompts를 조회하고 테스트할 수 있습니다."}
          </p>
          {error && (
            <pre
              role="alert"
              className="max-h-64 max-w-2xl overflow-auto rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-left font-mono text-xs whitespace-pre-wrap text-destructive"
            >
              {error}
            </pre>
          )}
        </div>
      )}
    </>
  );
}

function CountBadge({ n }: { n: number }) {
  return <span className="text-xs tabular-nums text-muted-foreground">{n}</span>;
}

function HistoryList({ entries, onClear }: { entries: HistoryEntry[]; onClear: () => void }) {
  if (entries.length === 0) {
    return (
      <p className="mt-16 text-center text-sm text-muted-foreground">아직 보낸 요청이 없습니다.</p>
    );
  }
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-3 p-4 md:p-6">
      <div className="flex justify-end">
        <Button variant="ghost" size="sm" onClick={onClear}>
          <Trash2 />
          기록 지우기
        </Button>
      </div>
      {entries.map((e) => (
        <details key={e.id} className="group rounded-lg border">
          <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-2 text-sm">
            <Badge variant={e.ok ? "secondary" : "destructive"}>{e.ok ? "OK" : "ERR"}</Badge>
            <span className="flex-1 truncate font-mono">{e.method}</span>
            <span className="text-xs tabular-nums text-muted-foreground">
              {Math.round(e.durationMs)}ms · {new Date(e.at).toLocaleTimeString()}
            </span>
          </summary>
          <div className="grid gap-3 border-t p-3 md:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <h4 className="text-xs font-medium text-muted-foreground">Request</h4>
              <JsonView value={e.request} className="max-h-64" />
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <h4 className="text-xs font-medium text-muted-foreground">Response</h4>
              <JsonView value={e.response} className="max-h-64" />
            </div>
          </div>
        </details>
      ))}
    </div>
  );
}

export function Welcome({
  onAdd,
  onImport,
  onSamples,
}: {
  onAdd: () => void;
  onImport: () => void;
  onSamples: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <ServerCog className="size-10 text-muted-foreground" />
      <div className="flex flex-col gap-1">
        <h2 className="font-semibold">MCP 서버를 추가하세요</h2>
        <p className="text-sm text-muted-foreground">
          STDIO 또는 Streamable HTTP 서버를 등록하고 연결해 기능을 테스트할 수 있습니다.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={onAdd}>
          <Plus />
          서버 추가
        </Button>
        <Button variant="outline" onClick={onImport}>
          <FileJson />
          JSON 가져오기
        </Button>
        <Button variant="ghost" onClick={onSamples}>
          샘플 서버 추가
        </Button>
      </div>
    </div>
  );
}
