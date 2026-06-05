"use client";

import { useEffect, useRef, useState } from "react";
import { SendHorizontal, Square } from "lucide-react";

import { ChatMarkdown } from "@/components/chat/markdown";
import { ChatSidebar } from "@/components/chat/chat-sidebar";
import { McpToolsMenu } from "@/components/chat/mcp-tools-menu";
import { ToolCallCard } from "@/components/chat/tool-call-card";
import { ServerRequestDialog } from "@/components/inspector/server-requests";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Textarea } from "@/components/ui/textarea";
import { useChatMcp } from "@/hooks/use-chat-mcp";
import { useConversations } from "@/hooks/use-conversations";
import type { ChatMessage, ChatRequest, ChatStreamEvent, MessagePart } from "@/lib/chat";
import { cn } from "@/lib/utils";

type Streaming = {
  conversationId: string;
  /** The assistant message being written; saved once the reply ends. */
  messageId: string;
  controller: AbortController;
};
type ChatError = { conversationId: string; message: string };

/** Applies one stream event to the assistant message being written. */
function applyEvent(message: ChatMessage, event: ChatStreamEvent): ChatMessage {
  const parts: MessagePart[] = [...(message.parts ?? [])];
  switch (event.type) {
    case "text": {
      const last = parts.at(-1);
      if (last?.type === "text") parts[parts.length - 1] = { ...last, text: last.text + event.text };
      else parts.push({ type: "text", text: event.text });
      return { ...message, content: message.content + event.text, parts };
    }
    case "tool_call":
      parts.push({
        type: "tool",
        call: {
          id: event.id,
          serverName: event.serverName,
          toolName: event.toolName,
          args: event.args,
          status: "running",
        },
      });
      return { ...message, parts };
    case "tool_result":
      return {
        ...message,
        parts: parts.map((p) =>
          p.type === "tool" && p.call.id === event.id
            ? {
                ...p,
                call: {
                  ...p.call,
                  status: event.ok ? "success" : "error",
                  result: event.result,
                  error: event.error,
                  durationMs: event.durationMs,
                },
              }
            : p,
        ),
      };
    case "error":
      return message;
  }
}

/** Marks tool calls that never got a result (reply stopped) as failed. */
function settleToolCalls(message: ChatMessage): ChatMessage {
  if (!message.parts?.some((p) => p.type === "tool" && p.call.status === "running")) {
    return message;
  }
  return {
    ...message,
    parts: message.parts.map((p) =>
      p.type === "tool" && p.call.status === "running"
        ? {
            ...p,
            call: { ...p.call, status: "error", error: "응답이 중단되어 결과를 받지 못했습니다." },
          }
        : p,
    ),
  };
}

/** Parts to render: messages without `parts` are a single text part. */
function partsOf(message: ChatMessage): MessagePart[] {
  return message.parts ?? (message.content ? [{ type: "text", text: message.content }] : []);
}

export function Chat({ defaultSidebarOpen = true }: { defaultSidebarOpen?: boolean }) {
  const [streaming, setStreaming] = useState<Streaming | null>(null);
  const {
    hydrated,
    loadingMessages,
    error: storageError,
    conversations,
    activeId,
    active,
    select,
    create,
    updateMessages,
    rename,
    remove,
  } = useConversations({ streamingMessageId: streaming?.messageId ?? null });
  const mcp = useChatMcp();
  const [input, setInput] = useState("");
  const [error, setError] = useState<ChatError | null>(null);
  const streamingRef = useRef<Streaming | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const messages = active?.messages ?? [];
  const isStreamingHere = streaming !== null && streaming.conversationId === activeId;
  const visibleError = error && error.conversationId === activeId ? error.message : null;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [active?.messages, activeId]);

  useEffect(() => () => streamingRef.current?.controller.abort(), []);

  async function send() {
    const text = input.trim();
    // Wait for stored messages so the model gets the whole history.
    if (!text || streaming || !hydrated || loadingMessages) return;

    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: text,
    };
    const assistantId = crypto.randomUUID();
    const history = [...messages, userMessage];
    const placeholder: ChatMessage = { id: assistantId, role: "assistant", content: "" };

    let conversationId: string;
    if (active) {
      conversationId = active.id;
      updateMessages(conversationId, (prev) => [...prev, userMessage, placeholder]);
    } else {
      conversationId = create(userMessage);
      updateMessages(conversationId, (prev) => [...prev, placeholder]);
    }

    const current: Streaming = {
      conversationId,
      messageId: assistantId,
      controller: new AbortController(),
    };
    streamingRef.current = current;
    setStreaming(current);
    setInput("");
    setError(null);

    const updateAssistant = (update: (m: ChatMessage) => ChatMessage) =>
      updateMessages(conversationId, (prev) =>
        prev.map((m) => (m.id === assistantId ? update(m) : m)),
      );
    const handleLine = (line: string) => {
      if (!line.trim()) return;
      const event = JSON.parse(line) as ChatStreamEvent;
      if (event.type === "error") throw new Error(event.message);
      updateAssistant((m) => applyEvent(m, event));
    };

    const request: ChatRequest = {
      // Earlier tool calls are not replayed; their outcome is in the answer text.
      messages: history.map(({ role, content }) => ({ role, content })),
      mcpServers: mcp.activeServers(),
      conversationId,
    };

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
        signal: current.controller.signal,
      });

      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error ?? `Request failed (${res.status})`);
      }

      // NDJSON: one ChatStreamEvent per line.
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        lines.forEach(handleLine);
      }
      handleLine(buffer + decoder.decode());
    } catch (err) {
      if (!current.controller.signal.aborted) {
        setError({
          conversationId,
          message: err instanceof Error ? err.message : "Unknown error",
        });
      }
    } finally {
      // Drop the assistant placeholder if nothing was streamed.
      updateMessages(conversationId, (prev) =>
        prev
          .filter((m) => m.id !== assistantId || m.content !== "" || m.parts?.length)
          .map((m) => (m.id === assistantId ? settleToolCalls(m) : m)),
      );
      streamingRef.current = null;
      setStreaming(null);
    }
  }

  function stop() {
    streaming?.controller.abort();
  }

  function deleteConversation(id: string) {
    if (streaming?.conversationId === id) streaming.controller.abort();
    if (error?.conversationId === id) setError(null);
    remove(id);
  }

  return (
    <SidebarProvider defaultOpen={defaultSidebarOpen}>
      <ChatSidebar
        hydrated={hydrated}
        conversations={conversations}
        activeId={activeId}
        onSelect={select}
        onRename={rename}
        onDelete={deleteConversation}
      />
      <SidebarInset className="h-dvh overflow-hidden">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
          <SidebarTrigger />
          <h1 className="flex-1 truncate text-sm font-semibold">
            {active?.title ?? "새 채팅"}
          </h1>
          <ThemeToggle />
        </header>

        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 py-6">
            {!hydrated || loadingMessages ? (
              <p className="mt-24 text-center text-sm text-muted-foreground animate-pulse">
                대화를 불러오는 중...
              </p>
            ) : messages.length === 0 ? (
              <p className="mt-24 text-center text-sm text-muted-foreground">
                Gemini에게 무엇이든 물어보세요.
                <br />
                <span className="text-xs">
                  입력창 왼쪽의 도구 버튼에서 MCP 서버를 켜면 그 서버의 도구를 사용해 답합니다.
                </span>
              </p>
            ) : (
              <ul className="flex flex-col gap-4">
                {messages.map((m, index) => {
                  const live = isStreamingHere && index === messages.length - 1;
                  const parts = m.role === "assistant" ? partsOf(m) : [];
                  const last = parts.at(-1);
                  // Waiting for the model: nothing yet, or all tool results are in.
                  const thinking =
                    live &&
                    (!last || (last.type === "tool" && last.call.status !== "running"));
                  return (
                    <li
                      key={m.id}
                      className={cn(
                        "max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed break-words",
                        m.role === "user"
                          ? "self-end whitespace-pre-wrap bg-primary text-primary-foreground"
                          : "self-start bg-muted text-foreground",
                        parts.some((p) => p.type === "tool") && "w-[85%]",
                      )}
                    >
                      {m.role === "user"
                        ? m.content
                        : parts.map((part, i) =>
                            part.type === "text" ? (
                              <ChatMarkdown key={i} content={part.text} />
                            ) : (
                              <ToolCallCard
                                key={part.call.id}
                                call={part.call}
                                interrupted={!live}
                              />
                            ),
                          )}
                      {thinking && (
                        <span className="block animate-pulse text-muted-foreground">
                          생각 중...
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {visibleError && (
              <p role="alert" className="mt-4 text-center text-sm text-destructive">
                {visibleError}
              </p>
            )}
            {storageError && (
              <p role="alert" className="mt-4 text-center text-xs text-destructive">
                저장소 오류: {storageError}
              </p>
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        <form
          className="mx-auto flex w-full max-w-3xl items-end gap-2 px-4 pt-2 pb-4"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <McpToolsMenu
            servers={mcp.servers}
            enabled={mcp.enabled}
            connections={mcp.connections}
            toolCount={mcp.toolCount}
            error={mcp.storeError}
            onToggle={mcp.toggle}
            onRetry={mcp.retry}
            onOpen={mcp.reloadServers}
          />
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              // Skip Enter while an IME (e.g. Korean) is composing a character.
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={
              streaming && !isStreamingHere
                ? "다른 채팅에서 응답을 받는 중입니다..."
                : "메시지를 입력하세요 (Shift+Enter 줄바꿈)"
            }
            aria-label="메시지 입력"
            rows={1}
            className="max-h-40 min-h-10 resize-none"
          />
          {isStreamingHere ? (
            <Button
              type="button"
              size="icon-lg"
              variant="outline"
              onClick={stop}
              aria-label="응답 중지"
            >
              <Square />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon-lg"
              disabled={!input.trim() || streaming !== null || !hydrated || loadingMessages}
              aria-label="보내기"
            >
              <SendHorizontal />
            </Button>
          )}
        </form>
      </SidebarInset>
      <ServerRequestDialog queue={mcp.requests} onRespond={mcp.respond} />
    </SidebarProvider>
  );
}
