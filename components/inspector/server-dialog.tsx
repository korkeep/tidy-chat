"use client";

import { useState } from "react";
import { Globe, Terminal } from "lucide-react";

import { KeyValueEditor } from "@/components/inspector/key-value-editor";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DEFAULT_TIMEOUT_MS,
  type InspectorSettings,
  type KeyValue,
  type McpServer,
  type ProtocolMode,
  type TransportType,
} from "@/lib/mcp/types";

const PROTOCOL_OPTIONS: { value: ProtocolMode; label: string }[] = [
  { value: "auto", label: "자동 (2026-07-28 우선, 2025로 폴백)" },
  { value: "legacy", label: "2025 이전 (initialize)" },
  { value: "modern", label: "2026-07-28 고정 (server/discover)" },
];

type ServerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Server being edited, or `null` to add a new one. */
  server: McpServer | null;
  existingNames: string[];
  onSave: (server: McpServer) => void;
};

export function ServerDialog({ open, onOpenChange, server, ...rest }: ServerDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {/* Remount the form each time so it starts from the selected server. */}
        {open && (
          <ServerForm
            key={server?.id ?? "new"}
            server={server}
            onCancel={() => onOpenChange(false)}
            {...rest}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ServerForm({
  server,
  existingNames,
  onSave,
  onCancel,
}: Omit<ServerDialogProps, "open" | "onOpenChange"> & { onCancel: () => void }) {
  const [name, setName] = useState(server?.name ?? "");
  const [transport, setTransport] = useState<TransportType>(server?.transport ?? "stdio");
  const [command, setCommand] = useState(server?.transport === "stdio" ? server.command : "");
  const [args, setArgs] = useState(
    server?.transport === "stdio" ? server.args.join("\n") : "",
  );
  const [env, setEnv] = useState<KeyValue[]>(
    server?.transport === "stdio" ? server.env : [],
  );
  const [url, setUrl] = useState(server?.transport === "http" ? server.url : "");
  const [headers, setHeaders] = useState<KeyValue[]>(
    server?.transport === "http" ? server.headers : [],
  );
  const [protocol, setProtocol] = useState<ProtocolMode>(server?.protocol ?? "auto");
  const [timeoutSec, setTimeoutSec] = useState(
    String((server?.timeoutMs ?? DEFAULT_TIMEOUT_MS) / 1000),
  );
  const [roots, setRoots] = useState((server?.roots ?? []).join("\n"));
  const [error, setError] = useState<string | null>(null);

  function readSettings(): InspectorSettings | string {
    const seconds = Number(timeoutSec);
    if (!Number.isFinite(seconds) || seconds < 1 || seconds > 1800) {
      return "타임아웃은 1 ~ 1800초 사이여야 합니다.";
    }
    const rootList = roots
      .split("\n")
      .map((r) => r.trim())
      .filter(Boolean);
    const invalid = rootList.find((r) => !r.startsWith("file://"));
    if (invalid) return `Root는 file:// URI여야 합니다: ${invalid}`;
    return {
      protocol,
      timeoutMs: Math.round(seconds * 1000),
      roots: rootList,
    };
  }

  function submit() {
    const trimmed = name.trim();
    if (!trimmed) return setError("이름을 입력하세요.");
    if (existingNames.includes(trimmed) && trimmed !== server?.name)
      return setError("같은 이름의 서버가 이미 있습니다.");

    const settings = readSettings();
    if (typeof settings === "string") return setError(settings);
    const id = server?.id ?? crypto.randomUUID();
    if (transport === "stdio") {
      if (!command.trim()) return setError("실행할 명령을 입력하세요.");
      onSave({
        ...settings,
        id,
        name: trimmed,
        transport,
        command: command.trim(),
        args: args.split("\n").map((a) => a.trim()).filter(Boolean),
        env: env.filter((kv) => kv.key.trim()),
      });
    } else {
      try {
        new URL(url);
      } catch {
        return setError("올바른 URL을 입력하세요.");
      }
      onSave({
        ...settings,
        id,
        name: trimmed,
        transport,
        url: url.trim(),
        headers: headers.filter((kv) => kv.key.trim()),
      });
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{server ? "서버 편집" : "MCP 서버 추가"}</DialogTitle>
        <DialogDescription>
          연결할 MCP 서버의 이름과 Transport 설정을 입력하세요.
        </DialogDescription>
      </DialogHeader>

      <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto px-0.5">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="server-name">이름</Label>
          <Input
            id="server-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="my-server"
            autoFocus
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>Transport</Label>
          <Tabs value={transport} onValueChange={(v) => setTransport(v as TransportType)}>
            <TabsList className="w-full">
              <TabsTrigger value="stdio">
                <Terminal />
                STDIO
              </TabsTrigger>
              <TabsTrigger value="http">
                <Globe />
                Streamable HTTP
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {transport === "stdio" ? (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="server-command">Command</Label>
              <Input
                id="server-command"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder="npx"
                className="font-mono"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="server-args">Arguments</Label>
              <Textarea
                id="server-args"
                value={args}
                onChange={(e) => setArgs(e.target.value)}
                placeholder={"-y\n@modelcontextprotocol/server-everything"}
                className="min-h-20 font-mono text-xs"
              />
              <p className="text-xs text-muted-foreground">한 줄에 인자 하나씩 입력합니다.</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>환경 변수</Label>
              <KeyValueEditor value={env} onChange={setEnv} addLabel="환경 변수" secret />
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="server-url">URL</Label>
              <Input
                id="server-url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com/mcp"
                className="font-mono"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>헤더</Label>
              <KeyValueEditor
                value={headers}
                onChange={setHeaders}
                keyPlaceholder="Authorization"
                valuePlaceholder="Bearer ..."
                addLabel="헤더"
                secret
              />
            </div>
          </>
        )}

        <details className="group rounded-lg border px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium">고급 설정</summary>
          <div className="flex flex-col gap-4 pt-3 pb-1">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="server-protocol">프로토콜 버전</Label>
              <Select
                items={PROTOCOL_OPTIONS}
                value={protocol}
                onValueChange={(v) => setProtocol(v as ProtocolMode)}
              >
                <SelectTrigger id="server-protocol" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROTOCOL_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {protocol === "auto" && transport === "stdio" && (
                <p className="text-xs text-muted-foreground">
                  자동 감지 시 버전 확인용으로 서버 프로세스를 한 번 더 실행했다가 종료합니다.
                </p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="server-timeout">요청 타임아웃 (초)</Label>
              <Input
                id="server-timeout"
                type="number"
                min={1}
                max={1800}
                value={timeoutSec}
                onChange={(e) => setTimeoutSec(e.target.value)}
                className="w-32"
              />
              <p className="text-xs text-muted-foreground">
                진행 알림이 오거나 사용자 입력(Elicitation/Sampling)을 기다리는 동안은 연장됩니다.
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="server-roots">Roots</Label>
              <Textarea
                id="server-roots"
                value={roots}
                onChange={(e) => setRoots(e.target.value)}
                placeholder="file:///home/user/project"
                className="min-h-16 font-mono text-xs"
              />
              <p className="text-xs text-muted-foreground">
                서버의 roots/list 요청에 응답할 file:// URI (한 줄에 하나).
              </p>
            </div>
          </div>
        </details>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          취소
        </Button>
        <Button type="submit">{server ? "저장" : "추가"}</Button>
      </DialogFooter>
    </form>
  );
}
