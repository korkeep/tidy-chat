"use client";

import { useRef, useState } from "react";
import { Check, Copy, Download, FileUp } from "lucide-react";

import { JsonView } from "@/components/inspector/json-view";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { parseConfig, serversToConfig } from "@/lib/mcp/config";
import type { McpServer } from "@/lib/mcp/types";

const EXAMPLE = `{
  "mcpServers": {
    "everything": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-everything"]
    },
    "remote": {
      "type": "http",
      "url": "https://example.com/mcp"
    }
  }
}`;

export function ImportDialog({
  open,
  onOpenChange,
  onImport,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (servers: McpServer[], replace: boolean) => void;
}) {
  const [text, setText] = useState("");
  const [replace, setReplace] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function submit() {
    const result = parseConfig(text);
    if (!result.ok) return setError(result.error);
    onImport(result.servers, replace);
    setText("");
    setError(null);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>설정 가져오기</DialogTitle>
          <DialogDescription>
            <code className="font-mono">mcpServers</code> 형식의 JSON을 붙여넣거나 파일을
            선택하세요. Claude Desktop, Cursor 등의 설정 파일과 호환됩니다.
          </DialogDescription>
        </DialogHeader>

        <Textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          placeholder={EXAMPLE}
          aria-label="설정 JSON"
          className="h-72 resize-none font-mono text-xs"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) setText(await file.text());
              e.target.value = "";
            }}
          />
          <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
            <FileUp />
            파일 선택
          </Button>
          <div className="flex items-center gap-2">
            <Switch id="import-replace" checked={replace} onCheckedChange={setReplace} />
            <Label htmlFor="import-replace">기존 서버 목록 대체</Label>
          </div>
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button onClick={submit} disabled={!text.trim()}>
            가져오기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ExportDialog({
  open,
  onOpenChange,
  servers,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  servers: McpServer[];
}) {
  const [copied, setCopied] = useState(false);
  const json = JSON.stringify(serversToConfig(servers), null, 2);

  async function copy() {
    await navigator.clipboard.writeText(json);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  function download() {
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "mcp.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>설정 내보내기</DialogTitle>
          <DialogDescription>
            서버 {servers.length}개를 <code className="font-mono">mcpServers</code> JSON으로
            내보냅니다. 환경 변수와 헤더 값이 그대로 포함되니 공유할 때 주의하세요.
          </DialogDescription>
        </DialogHeader>
        <JsonView value={json} className="h-72" />
        <DialogFooter>
          <Button variant="outline" onClick={copy}>
            {copied ? <Check /> : <Copy />}
            {copied ? "복사됨" : "복사"}
          </Button>
          <Button onClick={download}>
            <Download />
            mcp.json 다운로드
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
