"use client";

import { useState } from "react";
import { Bot, ExternalLink, FormInput, TriangleAlert } from "lucide-react";

import { MessageView } from "@/components/inspector/content-view";
import {
  ElicitationForm,
  initialElicitationValues,
  toElicitationContent,
  type ElicitationSchema,
  type ElicitationValues,
} from "@/components/inspector/elicitation-form";
import { JsonView } from "@/components/inspector/json-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ServerRequestMethod } from "@/lib/mcp/events";

export type PendingServerRequest = {
  serverId: string;
  serverName: string;
  requestId: string;
  method: ServerRequestMethod;
  params: Record<string, unknown>;
};

type Respond = (request: PendingServerRequest, result: unknown) => Promise<void>;

/**
 * Shows server → client requests one at a time. A person always decides:
 * nothing is accepted, opened or sent without an explicit click.
 */
export function ServerRequestDialog({
  queue,
  onRespond,
}: {
  queue: PendingServerRequest[];
  onRespond: Respond;
}) {
  const current = queue[0];
  return (
    <Dialog open={Boolean(current)}>
      <DialogContent className="sm:max-w-xl" showCloseButton={false}>
        {current &&
          (current.method === "elicitation/create" ? (
            <ElicitationRequest key={current.requestId} request={current} onRespond={onRespond} />
          ) : (
            <SamplingRequest key={current.requestId} request={current} onRespond={onRespond} />
          ))}
        {queue.length > 1 && (
          <p className="text-xs text-muted-foreground">대기 중인 요청 {queue.length - 1}개 더 있음</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function useSubmit(request: PendingServerRequest, onRespond: Respond) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(result: unknown) {
    setBusy(true);
    setError(null);
    try {
      await onRespond(request, result);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return { busy, error, setError, submit };
}

function RequestHeader({
  request,
  icon,
  title,
}: {
  request: PendingServerRequest;
  icon: React.ReactNode;
  title: string;
}) {
  return (
    <DialogHeader>
      <DialogTitle className="flex items-center gap-2">
        {icon}
        {title}
      </DialogTitle>
      <DialogDescription className="flex flex-wrap items-center gap-1.5">
        <Badge variant="outline">{request.serverName}</Badge>
        <code className="font-mono text-xs">{request.method}</code>
        <span>서버가 클라이언트에 요청했습니다.</span>
      </DialogDescription>
    </DialogHeader>
  );
}

/* -------------------------------- Elicitation ------------------------------- */

function ElicitationRequest({
  request,
  onRespond,
}: {
  request: PendingServerRequest;
  onRespond: Respond;
}) {
  const p = request.params;
  const isUrl = p.mode === "url";
  const schema = (p.requestedSchema ?? {}) as ElicitationSchema;
  const [values, setValues] = useState<ElicitationValues>(() => initialElicitationValues(schema));
  const { busy, error, setError, submit } = useSubmit(request, onRespond);

  function accept() {
    if (isUrl) {
      // Consent given by this click; open without exposing the page to us.
      window.open(String(p.url), "_blank", "noopener,noreferrer");
      return submit({ action: "accept" });
    }
    const result = toElicitationContent(schema, values);
    if ("error" in result) return setError(result.error);
    return submit({ action: "accept", content: result.content });
  }

  return (
    <div className="flex flex-col gap-4">
      <RequestHeader
        request={request}
        icon={<FormInput className="size-4" />}
        title={isUrl ? "외부 URL 열기 요청" : "정보 입력 요청 (Elicitation)"}
      />
      <p className="rounded-lg bg-muted/50 p-3 text-sm whitespace-pre-wrap">
        {String(p.message ?? "")}
      </p>

      <div className="max-h-[50vh] overflow-x-hidden overflow-y-auto px-0.5">
        {isUrl ? (
          <UrlPreview url={String(p.url ?? "")} />
        ) : (
          <ElicitationForm schema={schema} values={values} onChange={setValues} />
        )}
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button variant="ghost" disabled={busy} onClick={() => submit({ action: "cancel" })}>
          취소
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => submit({ action: "decline" })}>
          거절
        </Button>
        <Button disabled={busy} onClick={accept}>
          {isUrl && <ExternalLink />}
          {isUrl ? "열고 수락" : "수락"}
        </Button>
      </DialogFooter>
    </div>
  );
}

function UrlPreview({ url }: { url: string }) {
  let parsed: URL | null = null;
  try {
    parsed = new URL(url);
  } catch {
    // shown as invalid below
  }
  if (!parsed) {
    return <p className="text-sm text-destructive">올바르지 않은 URL입니다: {url}</p>;
  }
  const host = parsed.hostname;
  const start = url.indexOf(host);
  const punycode = host.split(".").some((part) => part.startsWith("xn--"));

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">
        &ldquo;열고 수락&rdquo;을 누르면 새 탭에서 아래 주소를 엽니다. 도메인을 확인하세요.
      </p>
      <code className="rounded-lg border p-3 font-mono text-xs break-all">
        {start >= 0 ? (
          <>
            {url.slice(0, start)}
            <strong className="text-sm text-foreground">{host}</strong>
            {url.slice(start + host.length)}
          </>
        ) : (
          url
        )}
      </code>
      {parsed.protocol !== "https:" && (
        <p className="flex items-center gap-1.5 text-xs text-destructive">
          <TriangleAlert className="size-3.5" />
          HTTPS가 아닌 주소입니다.
        </p>
      )}
      {punycode && (
        <p className="flex items-center gap-1.5 text-xs text-destructive">
          <TriangleAlert className="size-3.5" />
          국제화 도메인(punycode)입니다. 비슷하게 생긴 다른 도메인일 수 있습니다.
        </p>
      )}
    </div>
  );
}

/* --------------------------------- Sampling --------------------------------- */

const STOP_REASONS = ["endTurn", "stopSequence", "maxTokens"] as const;

function SamplingRequest({
  request,
  onRespond,
}: {
  request: PendingServerRequest;
  onRespond: Respond;
}) {
  const p = request.params;
  const messages = (Array.isArray(p.messages) ? p.messages : []) as {
    role?: string;
    content?: unknown;
  }[];
  const [text, setText] = useState("");
  const [model, setModel] = useState("inspector-manual");
  const [stopReason, setStopReason] = useState<string>("endTurn");
  const { busy, error, setError, submit } = useSubmit(request, onRespond);
  const tools = Array.isArray(p.tools) ? (p.tools as { name?: string }[]) : [];

  function approve() {
    if (!text.trim()) return setError("응답 내용을 입력하세요.");
    return submit({
      role: "assistant",
      content: { type: "text", text },
      model: model.trim() || "inspector-manual",
      stopReason,
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <RequestHeader request={request} icon={<Bot className="size-4" />} title="LLM 응답 요청 (Sampling)" />

      <div className="flex max-h-[55vh] flex-col gap-4 overflow-y-auto px-0.5">
        <div className="flex flex-wrap gap-1.5 text-xs">
          {p.maxTokens !== undefined && <Badge variant="outline">maxTokens {String(p.maxTokens)}</Badge>}
          {p.temperature !== undefined && (
            <Badge variant="outline">temperature {String(p.temperature)}</Badge>
          )}
          {p.includeContext !== undefined && (
            <Badge variant="outline">includeContext {String(p.includeContext)}</Badge>
          )}
          {tools.length > 0 && (
            <Badge variant="outline">tools: {tools.map((t) => t.name).join(", ")}</Badge>
          )}
        </div>
        {typeof p.systemPrompt === "string" && (
          <div className="flex flex-col gap-1">
            <h4 className="text-xs font-medium text-muted-foreground">systemPrompt</h4>
            <p className="rounded-lg border p-2 text-sm whitespace-pre-wrap">{p.systemPrompt}</p>
          </div>
        )}
        {p.modelPreferences !== undefined && (
          <div className="flex flex-col gap-1">
            <h4 className="text-xs font-medium text-muted-foreground">modelPreferences</h4>
            <JsonView value={p.modelPreferences} className="max-h-32" />
          </div>
        )}
        <div className="flex flex-col gap-3">
          <h4 className="text-xs font-medium text-muted-foreground">messages</h4>
          {messages.map((m, i) => (
            <MessageView key={i} role={m.role} content={m.content} />
          ))}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="sampling-text">응답 (assistant)</Label>
          <Textarea
            id="sampling-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="min-h-24"
            placeholder="서버에 돌려줄 응답을 입력하세요"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sampling-model">model</Label>
            <Input id="sampling-model" value={model} onChange={(e) => setModel(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sampling-stop">stopReason</Label>
            <Select value={stopReason} onValueChange={(v) => setStopReason(String(v))}>
              <SelectTrigger id="sampling-stop" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STOP_REASONS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => submit({ error: "사용자가 Sampling 요청을 거부했습니다." })}
        >
          거부
        </Button>
        <Button disabled={busy} onClick={approve}>
          승인하고 보내기
        </Button>
      </DialogFooter>
    </div>
  );
}
