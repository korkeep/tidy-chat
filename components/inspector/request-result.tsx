"use client";

import { useRef, useState } from "react";
import { Braces, CircleAlert, CircleCheck, Loader2, Square } from "lucide-react";

import { ResultView } from "@/components/inspector/content-view";
import { JsonView } from "@/components/inspector/json-view";
import { useSession } from "@/components/inspector/session-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { RequestMethod } from "@/lib/mcp/types";

type RequestState =
  | { status: "idle" }
  | { status: "loading"; callId: string }
  | { status: "done"; method: RequestMethod; result: unknown; durationMs: number }
  | { status: "error"; message: string; durationMs?: number };

/** Runs one MCP request at a time with progress and cancel, and tracks its result. */
export function useRequest() {
  const session = useSession();
  const [state, setState] = useState<RequestState>({ status: "idle" });
  const controllerRef = useRef<AbortController | null>(null);

  async function run(method: RequestMethod, params: Record<string, unknown>) {
    const callId = crypto.randomUUID();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ status: "loading", callId });
    const started = performance.now();
    try {
      const result = await session.call(method, params, { callId, signal: controller.signal });
      setState({ status: "done", method, result, durationMs: performance.now() - started });
    } catch (e) {
      setState({
        status: "error",
        message: controller.signal.aborted ? "요청을 취소했습니다." : (e as Error).message,
        durationMs: performance.now() - started,
      });
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }

  return {
    state,
    run,
    cancel: () => controllerRef.current?.abort(),
    fail: (message: string) => setState({ status: "error", message }),
  };
}

export function RequestResult({
  request,
}: {
  request: ReturnType<typeof useRequest>;
}) {
  const { progress } = useSession();
  const [raw, setRaw] = useState(false);
  const { state } = request;

  if (state.status === "idle") return null;

  if (state.status === "loading") {
    const p = progress[state.callId];
    const percent = p?.total ? Math.min(100, (p.progress / p.total) * 100) : null;
    return (
      <section className="flex flex-col gap-2" aria-live="polite">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          <span className="flex-1">
            요청 중...
            {p && (
              <span className="ml-1 tabular-nums">
                {p.progress}
                {p.total !== undefined && ` / ${p.total}`}
                {p.message && ` · ${p.message}`}
              </span>
            )}
          </span>
          <Button variant="outline" size="xs" onClick={request.cancel}>
            <Square />
            취소
          </Button>
        </div>
        {p && (
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className={
                percent === null
                  ? "h-full w-1/3 animate-pulse rounded-full bg-primary"
                  : "h-full rounded-full bg-primary transition-[width]"
              }
              style={percent === null ? undefined : { width: `${percent}%` }}
            />
          </div>
        )}
      </section>
    );
  }

  // MCP tool results report failures in-band with `isError: true`.
  const isToolError =
    state.status === "done" &&
    typeof state.result === "object" &&
    state.result !== null &&
    (state.result as { isError?: boolean }).isError === true;
  const ok = state.status === "done" && !isToolError;

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h3 className="shrink-0 text-sm font-medium">결과</h3>
        <Badge variant={ok ? "secondary" : "destructive"}>
          {ok ? <CircleCheck /> : <CircleAlert />}
          {ok ? "성공" : isToolError ? "isError" : "오류"}
        </Badge>
        {state.durationMs !== undefined && (
          <span className="text-xs tabular-nums text-muted-foreground">
            {Math.round(state.durationMs)}ms
          </span>
        )}
        {state.status === "done" && (
          <Button
            variant={raw ? "secondary" : "ghost"}
            size="xs"
            className="ml-auto"
            onClick={() => setRaw((r) => !r)}
          >
            <Braces />
            Raw JSON
          </Button>
        )}
      </div>
      {state.status === "error" ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm whitespace-pre-wrap text-destructive"
        >
          {state.message}
        </p>
      ) : raw ? (
        <JsonView value={state.result} className="max-h-96" />
      ) : (
        <ResultView method={state.method} result={state.result} />
      )}
    </section>
  );
}
