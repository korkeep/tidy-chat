"use client";

import { useState } from "react";
import { Download, FileText, Link2, Loader2 } from "lucide-react";

import { JsonView } from "@/components/inspector/json-view";
import { useOptionalSession } from "@/components/inspector/session-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Renders MCP content blocks (tool results, resource contents, prompt and
// sampling messages). Server data is untrusted: media is rendered directly
// only from inline base64 or from this app's own media store (`src` under
// /api/data/assets/, which the chat writes); remote image URLs load only
// after a click.

type Block = Record<string, unknown> & { type?: string };

function str(v: unknown) {
  return typeof v === "string" ? v : undefined;
}

function dataUrl(mimeType: string | undefined, data: string | undefined, kind: "image" | "audio") {
  if (!mimeType?.startsWith(`${kind}/`) || !data) return null;
  if (!/^[A-Za-z0-9+/=\s]+$/.test(data)) return null;
  return `data:${mimeType};base64,${data}`;
}

/** Media the chat moved to Supabase Storage (see lib/mcp/chat-tools.ts). */
function storedUrl(src: string | undefined) {
  return src && /^\/api\/data\/assets\/[0-9a-f-]+\/[0-9a-f-]+\.[a-z0-9]+$/i.test(src)
    ? src
    : null;
}

function mediaSrc(block: Block, kind: "image" | "audio") {
  return dataUrl(str(block.mimeType), str(block.data), kind) ?? storedUrl(str(block.src));
}

/* ------------------------- images embedded in text ------------------------- */

// Servers often return images inside text (raw base64, a data: URL, a JSON
// payload such as Workers AI's `{ "image": "<base64>" }`, or a URL) instead
// of an `image` content block. Detect those so they can be shown as images.

const BASE64_SIGNATURES: [string, string][] = [
  ["/9j/", "image/jpeg"],
  ["iVBORw0KGgo", "image/png"],
  ["R0lGOD", "image/gif"],
  ["UklGR", "image/webp"],
];
const DATA_URL = /data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/]+=*/g;
const RAW_BASE64 = /(?:\/9j\/|iVBORw0KGgo|R0lGOD|UklGR)[A-Za-z0-9+/]{100,}=*/g;
const IMAGE_URL = /https?:\/\/[^\s"'<>)]+?\.(?:png|jpe?g|gif|webp)(?:\?[^\s"'<>)]*)?/gi;

type FoundImage = { src: string; remote: boolean };

function findImages(text: string): FoundImage[] {
  const found = new Map<string, FoundImage>();
  for (const m of text.match(DATA_URL) ?? []) found.set(m, { src: m, remote: false });
  for (const m of text.match(RAW_BASE64) ?? []) {
    const mime = BASE64_SIGNATURES.find(([sig]) => m.startsWith(sig))?.[1];
    // Skip the base64 part of a data: URL found above.
    if (mime && ![...found.keys()].some((k) => k.endsWith(m))) {
      found.set(m, { src: `data:${mime};base64,${m}`, remote: false });
    }
  }
  for (const m of text.match(IMAGE_URL) ?? []) found.set(m, { src: m, remote: true });
  return [...found.values()];
}

/** Collects images from every string inside a JSON value (structuredContent). */
function findImagesInValue(value: unknown, out: FoundImage[] = [], depth = 0): FoundImage[] {
  if (depth > 6 || out.length >= 8) return out;
  if (typeof value === "string") out.push(...findImages(value));
  else if (Array.isArray(value)) value.forEach((v) => findImagesInValue(v, out, depth + 1));
  else if (value && typeof value === "object") {
    Object.values(value).forEach((v) => findImagesInValue(v, out, depth + 1));
  }
  return out;
}

/** Replaces long base64 runs so the text stays readable. */
function shortenBase64(text: string) {
  return text
    .replace(DATA_URL, (m) => `[이미지 data URL · ${Math.round((m.length * 3) / 4 / 1024)} KB]`)
    .replace(RAW_BASE64, (m) => `[이미지 base64 · ${Math.round((m.length * 3) / 4 / 1024)} KB]`);
}

function ImagePreview({ image }: { image: FoundImage }) {
  const [load, setLoad] = useState(!image.remote);
  if (!load) {
    return (
      <div className="flex flex-col gap-1.5 rounded-lg border border-dashed p-3">
        <code className="font-mono text-xs break-all text-muted-foreground">{image.src}</code>
        <Button variant="outline" size="sm" className="w-fit" onClick={() => setLoad(true)}>
          외부 이미지 불러오기
        </Button>
      </div>
    );
  }
  return (
    <a href={image.remote ? image.src : undefined} target="_blank" rel="noopener noreferrer">
      {/* eslint-disable-next-line @next/next/no-img-element -- server-provided image */}
      <img
        src={image.src}
        alt="결과 이미지"
        referrerPolicy="no-referrer"
        className="max-h-[32rem] w-fit max-w-full rounded-lg border"
      />
    </a>
  );
}

function ImageList({ images }: { images: FoundImage[] }) {
  if (images.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {images.map((image) => (
        <ImagePreview key={image.src.slice(0, 200)} image={image} />
      ))}
    </div>
  );
}

function TextBlock({ text }: { text: string }) {
  const images = findImages(text);
  return (
    <div className="flex flex-col gap-2">
      <ImageList images={images} />
      <p className="rounded-lg border bg-muted/30 p-3 text-sm whitespace-pre-wrap break-words">
        {images.length ? shortenBase64(text) : text}
      </p>
    </div>
  );
}

function downloadBase64(name: string, mimeType: string | undefined, base64: string) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: mimeType ?? "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name.split("/").filter(Boolean).at(-1) || "resource";
  a.click();
  URL.revokeObjectURL(url);
}

/** One resource content item: `{ uri, mimeType, text | blob }`. */
export function ResourceContents({ item }: { item: Record<string, unknown> }) {
  const uri = str(item.uri) ?? "";
  const mimeType = str(item.mimeType);
  const text = str(item.text);
  const blob = str(item.blob);
  const image = blob ? dataUrl(mimeType, blob, "image") : null;
  const audio = blob ? dataUrl(mimeType, blob, "audio") : null;

  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <FileText className="size-3.5 text-muted-foreground" />
        <code className="font-mono break-all">{uri}</code>
        {mimeType && <Badge variant="outline">{mimeType}</Badge>}
      </div>
      {text !== undefined ? (
        <JsonView value={text} className="max-h-80" />
      ) : image ? (
        // eslint-disable-next-line @next/next/no-img-element -- inline data URL
        <img src={image} alt={uri} className="max-h-80 w-fit rounded border" />
      ) : audio ? (
        <audio controls src={audio} className="w-full" />
      ) : blob ? (
        <Button
          variant="outline"
          size="sm"
          className="w-fit"
          onClick={() => downloadBase64(uri, mimeType, blob)}
        >
          <Download />
          바이너리 다운로드 ({Math.round((blob.length * 3) / 4 / 1024)} KB)
        </Button>
      ) : null}
    </div>
  );
}

function ResourceLinkBlock({ block }: { block: Block }) {
  const session = useOptionalSession();
  const [state, setState] = useState<
    { status: "idle" } | { status: "loading" } | { status: "done"; contents: Record<string, unknown>[] } | { status: "error"; message: string }
  >({ status: "idle" });
  const uri = str(block.uri) ?? "";

  async function read() {
    if (!session) return;
    setState({ status: "loading" });
    try {
      const result = (await session.rpc("resources/read", { uri })) as {
        contents?: Record<string, unknown>[];
      };
      setState({ status: "done", contents: result.contents ?? [] });
    } catch (e) {
      setState({ status: "error", message: (e as Error).message });
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-dashed p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link2 className="size-4 text-muted-foreground" />
        <span className="font-medium">{str(block.title) ?? str(block.name) ?? uri}</span>
        {str(block.mimeType) && <Badge variant="outline">{str(block.mimeType)}</Badge>}
        {session && (
          <Button
            variant="ghost"
            size="xs"
            onClick={read}
            disabled={state.status === "loading"}
          >
            {state.status === "loading" && <Loader2 className="animate-spin" />}
            읽기
          </Button>
        )}
      </div>
      <code className="font-mono text-xs break-all text-muted-foreground">{uri}</code>
      {str(block.description) && (
        <p className="text-xs text-muted-foreground">{str(block.description)}</p>
      )}
      {state.status === "error" && <p className="text-xs text-destructive">{state.message}</p>}
      {state.status === "done" &&
        state.contents.map((c, i) => <ResourceContents key={i} item={c} />)}
    </div>
  );
}

export function ContentBlock({ block }: { block: Block }) {
  switch (block.type) {
    case "text":
      return <TextBlock text={str(block.text) ?? ""} />;
    case "image": {
      const src = mediaSrc(block, "image");
      return src ? (
        // eslint-disable-next-line @next/next/no-img-element -- data URL or same-origin media
        <img src={src} alt="image content" className="max-h-80 w-fit max-w-full rounded border" />
      ) : (
        <JsonView value={block} />
      );
    }
    case "audio": {
      const src = mediaSrc(block, "audio");
      return src ? <audio controls src={src} className="w-full" /> : <JsonView value={block} />;
    }
    case "resource_link":
      return <ResourceLinkBlock block={block} />;
    case "resource":
      return <ResourceContents item={(block.resource ?? {}) as Record<string, unknown>} />;
    default:
      // tool_use / tool_result (sampling) and future block types.
      return (
        <div className="flex flex-col gap-1">
          <Badge variant="outline">{block.type ?? "unknown"}</Badge>
          <JsonView value={block} className="max-h-60" />
        </div>
      );
  }
}

export function ContentList({ content }: { content: unknown }) {
  const blocks = (Array.isArray(content) ? content : content ? [content] : []) as Block[];
  if (blocks.length === 0) {
    return <p className="text-sm text-muted-foreground">(내용 없음)</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      {blocks.map((b, i) => (
        <ContentBlock key={i} block={b} />
      ))}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h4 className="text-xs font-medium text-muted-foreground">{title}</h4>
      {children}
    </div>
  );
}

/** Pretty view of a tools/call, resources/read or prompts/get result. */
export function ResultView({ method, result }: { method: string; result: unknown }) {
  const r = (result ?? {}) as Record<string, unknown>;

  if (method === "tools/call") {
    return (
      <div className="flex flex-col gap-3">
        <Section title="content">
          <ContentList content={r.content} />
        </Section>
        {r.structuredContent !== undefined && (
          <Section title="structuredContent">
            <ImageList images={findImagesInValue(r.structuredContent)} />
            <JsonView value={r.structuredContent} className="max-h-80" />
          </Section>
        )}
      </div>
    );
  }

  if (method === "resources/read") {
    const contents = (Array.isArray(r.contents) ? r.contents : []) as Record<string, unknown>[];
    return (
      <div className="flex flex-col gap-2">
        {contents.map((c, i) => (
          <ResourceContents key={i} item={c} />
        ))}
      </div>
    );
  }

  if (method === "prompts/get") {
    const messages = (Array.isArray(r.messages) ? r.messages : []) as {
      role?: string;
      content?: unknown;
    }[];
    return (
      <div className="flex flex-col gap-3">
        {str(r.description) && <p className="text-sm text-muted-foreground">{str(r.description)}</p>}
        {messages.map((m, i) => (
          <MessageView key={i} role={m.role} content={m.content} />
        ))}
      </div>
    );
  }

  return <JsonView value={result} />;
}

export function MessageView({ role, content }: { role?: string; content: unknown }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Badge
        variant={role === "assistant" ? "secondary" : "outline"}
        className={cn(role === "assistant" && "self-end")}
      >
        {role ?? "?"}
      </Badge>
      <ContentList content={content} />
    </div>
  );
}
