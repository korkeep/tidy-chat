"use client";

import { CheckCircle2, ChevronRight, Loader2, Wrench, XCircle } from "lucide-react";

import { ContentBlock, ContentList } from "@/components/inspector/content-view";
import { JsonView } from "@/components/inspector/json-view";
import { Badge } from "@/components/ui/badge";
import type { ToolCall } from "@/lib/chat";
import { cn } from "@/lib/utils";

const STATUS = {
  running: { label: "실행 중", icon: Loader2, className: "animate-spin text-muted-foreground" },
  success: { label: "완료", icon: CheckCircle2, className: "text-emerald-600 dark:text-emerald-400" },
  error: { label: "실패", icon: XCircle, className: "text-destructive" },
} as const;

function formatValue(value: unknown) {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function formatDuration(ms: number) {
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

/** Shows one MCP tool call: which tool ran, with what arguments, and what it returned. */
export function ToolCallCard({ call, interrupted }: { call: ToolCall; interrupted?: boolean }) {
  // A call still "running" after the reply ended was cut off (stop / reload).
  const status = call.status === "running" && interrupted ? "error" : call.status;
  const { label, icon: Icon, className } = STATUS[status];
  const args = Object.entries(call.args);
  const result = (call.result ?? {}) as Record<string, unknown>;
  const blocks = (Array.isArray(result.content) ? result.content : []) as Record<string, unknown>[];
  // Media is what the person asked for (e.g. a generated image): show it
  // right away; everything else stays folded under the result toggle.
  const isMedia = (b: Record<string, unknown>) => b.type === "image" || b.type === "audio";
  const media = call.error ? [] : blocks.filter(isMedia);
  const rest = blocks.filter((b) => !isMedia(b));

  return (
    <div className="not-prose my-2 overflow-hidden rounded-xl border bg-background text-foreground first:mt-0 last:mb-0">
      <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-2">
        <Wrench className="size-3.5 shrink-0 text-muted-foreground" />
        <div className="flex min-w-0 flex-1 items-baseline gap-1.5 text-xs">
          <span className="truncate text-muted-foreground">{call.serverName}</span>
          <span className="text-muted-foreground/60">/</span>
          <span className="truncate font-mono font-semibold">{call.toolName}</span>
        </div>
        {call.durationMs !== undefined && (
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {formatDuration(call.durationMs)}
          </span>
        )}
        <Badge variant="outline" className="gap-1">
          <Icon className={cn("size-3", className)} />
          {call.status === "running" && interrupted ? "중단됨" : label}
        </Badge>
      </div>

      <div className="px-3 py-2">
        <p className="mb-1 text-[11px] font-medium text-muted-foreground">매개변수</p>
        {args.length === 0 ? (
          <p className="text-xs text-muted-foreground">(없음)</p>
        ) : (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 font-mono text-xs">
            {args.map(([key, value]) => (
              <div key={key} className="contents">
                <dt className="text-muted-foreground">{key}</dt>
                <dd className="break-all whitespace-pre-wrap">{formatValue(value)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      {media.length > 0 && (
        <div className="flex flex-col gap-2 border-t px-3 py-3">
          {media.map((block, i) => (
            <ContentBlock key={i} block={block} />
          ))}
        </div>
      )}

      {status !== "running" && (
        <details className="group border-t">
          <summary className="flex cursor-pointer list-none items-center gap-1 px-3 py-2 text-[11px] font-medium text-muted-foreground select-none hover:text-foreground [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" />
            {call.error ? "오류" : result.isError ? "도구 오류 응답" : "응답 결과"}
          </summary>
          <div className="flex max-h-96 flex-col gap-2 overflow-y-auto px-3 pb-3 text-xs">
            {call.error ? (
              <p className="whitespace-pre-wrap text-destructive">{call.error}</p>
            ) : call.status === "running" ? (
              <p className="text-muted-foreground">응답을 받기 전에 중단되었습니다.</p>
            ) : (
              <>
                {(rest.length > 0 || media.length === 0) && <ContentList content={rest} />}
                {result.structuredContent !== undefined && (
                  <JsonView value={result.structuredContent} className="max-h-60" />
                )}
              </>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
