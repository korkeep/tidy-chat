"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";

import { JsonView } from "@/components/inspector/json-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LOG_LEVELS, type LogLevel, type SessionEvent } from "@/lib/mcp/events";
import { cn } from "@/lib/utils";

const FILTERS = [
  ["all", "전체"],
  ["log", "로그"],
  ["stderr", "stderr"],
  ["other", "알림"],
] as const;
type Filter = (typeof FILTERS)[number][0];

const LEVEL_STYLE: Partial<Record<LogLevel, string>> = {
  warning: "text-amber-600 dark:text-amber-400",
  error: "text-destructive",
  critical: "text-destructive",
  alert: "text-destructive",
  emergency: "text-destructive",
};

function matches(filter: Filter, e: SessionEvent) {
  if (filter === "all") return true;
  if (filter === "log") return e.type === "log";
  if (filter === "stderr") return e.type === "stderr";
  return e.type !== "log" && e.type !== "stderr";
}

function summary(e: SessionEvent): { label: string; text?: string; data?: unknown } {
  switch (e.type) {
    case "log":
      return {
        label: e.level,
        text: e.logger,
        data: typeof e.data === "string" ? undefined : e.data,
        ...(typeof e.data === "string" && { text: [e.logger, e.data].filter(Boolean).join(" · ") }),
      };
    case "stderr":
      return { label: "stderr", text: e.line };
    case "list_changed":
      return { label: "list_changed", text: `${e.kind} 목록이 바뀌었습니다 (${e.items.length}개)` };
    case "resource_updated":
      return { label: "resource_updated", text: e.uri };
    case "roots_listed":
      return { label: "roots/list", text: `서버가 roots를 조회했습니다 (${e.roots.length}개)`, data: e.roots };
    case "server_request":
      return { label: e.method, text: "서버 요청 수신", data: e.params };
    case "server_request_resolved":
      return {
        label: "응답",
        text: e.outcome === "timeout" ? "시간 초과로 자동 응답했습니다." : "응답을 보냈습니다.",
      };
    case "closed":
      return { label: "closed", text: e.reason };
    case "progress":
      return { label: "progress", text: `${e.progress}${e.total ? ` / ${e.total}` : ""} ${e.message ?? ""}` };
  }
}

export function NotificationsPanel({
  events,
  logLevel,
  canSetLevel,
  onSetLevel,
  onClear,
}: {
  events: SessionEvent[];
  logLevel?: LogLevel;
  /** False when a 2025-era server didn't declare the `logging` capability. */
  canSetLevel: boolean;
  onSetLevel: (level: LogLevel) => Promise<void>;
  onClear: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [levelError, setLevelError] = useState<string | null>(null);
  const visible = events.filter((e) => matches(filter, e)).reverse();

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-3 p-4 md:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1">
          {FILTERS.map(([value, label]) => (
            <Button
              key={value}
              size="xs"
              variant={filter === value ? "secondary" : "ghost"}
              onClick={() => setFilter(value)}
            >
              {label}
            </Button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Label htmlFor="log-level" className="text-xs text-muted-foreground">
            로그 레벨
          </Label>
          <Select
            value={logLevel ?? null}
            onValueChange={(v) => {
              if (!v) return;
              setLevelError(null);
              onSetLevel(v as LogLevel).catch((e: Error) =>
                setLevelError(`로그 레벨 설정 실패: ${e.message}`),
              );
            }}
            disabled={!canSetLevel}
          >
            <SelectTrigger id="log-level" size="sm" className="w-28">
              <SelectValue placeholder="미설정" />
            </SelectTrigger>
            <SelectContent>
              {LOG_LEVELS.map((l) => (
                <SelectItem key={l} value={l}>
                  {l}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="ghost" size="sm" onClick={onClear} disabled={events.length === 0}>
            <Trash2 />
            지우기
          </Button>
        </div>
      </div>
      {levelError && <p className="text-xs text-destructive">{levelError}</p>}
      {!canSetLevel && (
        <p className="text-xs text-muted-foreground">
          이 서버는 logging capability를 선언하지 않아 로그 레벨을 설정할 수 없습니다.
        </p>
      )}

      {visible.length === 0 ? (
        <p className="mt-12 text-center text-sm text-muted-foreground">받은 알림이 없습니다.</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border">
          {visible.map((e) => {
            const s = summary(e);
            return (
              <li key={e.seq} className="flex flex-col gap-1.5 px-3 py-2 text-sm">
                <div className="flex items-start gap-2">
                  <span className="shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">
                    {new Date(e.at).toLocaleTimeString()}
                  </span>
                  <Badge
                    variant={e.type === "stderr" ? "outline" : "secondary"}
                    className={cn("shrink-0", e.type === "log" && LEVEL_STYLE[e.level])}
                  >
                    {s.label}
                  </Badge>
                  {s.text && (
                    <span
                      className={cn(
                        "min-w-0 flex-1 break-words whitespace-pre-wrap",
                        e.type === "stderr" && "font-mono text-xs",
                      )}
                    >
                      {s.text}
                    </span>
                  )}
                </div>
                {s.data !== undefined && <JsonView value={s.data} className="max-h-48" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
