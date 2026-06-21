import { checkReadRequest, errorResponse } from "@/lib/mcp/api-guard";
import type { SessionEvent } from "@/lib/mcp/events";
import { SessionError, subscribeEvents } from "@/lib/mcp/session-manager";

const KEEP_ALIVE_MS = 15_000;

/**
 * Server-Sent Events stream of one session's events (logs, progress, list
 * changes, server requests, ...). `Last-Event-ID` (sent automatically by
 * EventSource on reconnect) or `?after=` replays events the browser missed.
 */
export async function GET(request: Request) {
  try {
    checkReadRequest(request);
    const url = new URL(request.url);
    const sessionId = url.searchParams.get("sessionId");
    if (!sessionId) throw new SessionError("sessionId가 필요합니다.", 400);
    const after = Number(request.headers.get("last-event-id") ?? url.searchParams.get("after") ?? 0);

    const encoder = new TextEncoder();
    let cleanup = () => {};

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (text: string) => {
          try {
            controller.enqueue(encoder.encode(text));
          } catch {
            cleanup();
          }
        };
        const unsubscribe = subscribeEvents(sessionId, after || 0, (event: SessionEvent) => {
          send(`id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`);
          if (event.type === "closed") {
            cleanup();
            try {
              controller.close();
            } catch {
              // already closed
            }
          }
        });
        const keepAlive = setInterval(() => send(": keep-alive\n\n"), KEEP_ALIVE_MS);
        cleanup = () => {
          clearInterval(keepAlive);
          unsubscribe();
        };
        request.signal.addEventListener("abort", () => cleanup(), { once: true });
      },
      cancel() {
        cleanup();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
