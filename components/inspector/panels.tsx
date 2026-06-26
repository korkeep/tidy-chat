"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bell, BellOff, Braces, Play, TriangleAlert } from "lucide-react";

import { ItemList } from "@/components/inspector/item-list";
import { JsonView } from "@/components/inspector/json-view";
import { RequestResult, useRequest } from "@/components/inspector/request-result";
import {
  initialValues,
  SchemaForm,
  toArguments,
  type Completer,
  type FormValues,
} from "@/components/inspector/schema-form";
import { useSession } from "@/components/inspector/session-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type {
  JsonSchema,
  McpIcon,
  McpPrompt,
  McpResource,
  McpResourceTemplate,
  McpTool,
} from "@/lib/mcp/types";

/** List on the left, detail on the right; stacks on small screens. */
function MasterDetail({ list, detail }: { list: ReactNode; detail: ReactNode }) {
  return (
    <div className="grid min-h-0 flex-1 grid-rows-[auto_1fr] md:grid-cols-[18rem_1fr] md:grid-rows-1">
      <div className="max-h-60 overflow-y-auto border-b p-3 md:max-h-none md:border-r md:border-b-0">
        {list}
      </div>
      <div className="min-h-0 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 md:p-6">{detail}</div>
      </div>
    </div>
  );
}

function EmptyDetail({ children }: { children: ReactNode }) {
  return <p className="mt-16 text-center text-sm text-muted-foreground">{children}</p>;
}

/** Server-supplied icons: only inline data URLs or https, never other schemes. */
function ServerIcon({ icons }: { icons?: McpIcon[] }) {
  const icon = icons?.find((i) => /^(data:image\/|https:)/.test(i.src));
  if (!icon) return null;
  // eslint-disable-next-line @next/next/no-img-element -- arbitrary server icon
  return <img src={icon.src} alt="" className="size-5 rounded" referrerPolicy="no-referrer" />;
}

function DetailHeader({
  title,
  subtitle,
  description,
  icons,
  badges,
}: {
  title: string;
  subtitle?: string;
  description?: string;
  icons?: McpIcon[];
  badges?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <ServerIcon icons={icons} />
        <h2 className="text-base font-semibold break-all">{title}</h2>
        {subtitle && subtitle !== title && (
          <code className="font-mono text-xs text-muted-foreground">{subtitle}</code>
        )}
        {badges}
      </div>
      {description && (
        <p className="text-sm whitespace-pre-wrap text-muted-foreground">{description}</p>
      )}
    </header>
  );
}

/** `completion/complete` for prompt arguments or resource template variables. */
function useCompleter(ref: Record<string, unknown>): Completer | undefined {
  const { rpc, supportsCompletions } = useSession();
  if (!supportsCompletions) return undefined;
  return async (name, value, values) => {
    const context = Object.fromEntries(
      Object.entries(values).filter(([k, v]) => k !== name && typeof v === "string" && v),
    );
    const result = (await rpc("completion/complete", {
      ref,
      argument: { name, value },
      ...(Object.keys(context).length && { context: { arguments: context } }),
    })) as { completion?: { values?: string[] } };
    return result.completion?.values ?? [];
  };
}

/* ----------------------------------- Tools ---------------------------------- */

export function ToolsPanel({ tools }: { tools: McpTool[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const tool = tools.find((t) => t.name === selected) ?? null;

  return (
    <MasterDetail
      list={
        <ItemList
          items={tools.map((t) => ({ id: t.name, title: t.name, subtitle: t.description }))}
          selectedId={selected}
          onSelect={setSelected}
          emptyText="이 서버는 Tool을 제공하지 않습니다."
        />
      }
      detail={
        tool ? (
          <ToolDetail key={tool.name} tool={tool} />
        ) : (
          <EmptyDetail>왼쪽에서 Tool을 선택하세요.</EmptyDetail>
        )
      }
    />
  );
}

type ArgsMode = "form" | "json" | "schema";

const HINTS = [
  ["readOnlyHint", "read-only"],
  ["destructiveHint", "destructive"],
  ["idempotentHint", "idempotent"],
  ["openWorldHint", "open-world"],
] as const;

function ToolDetail({ tool }: { tool: McpTool }) {
  const [values, setValues] = useState<FormValues>(() => initialValues(tool.inputSchema));
  const [json, setJson] = useState("{}");
  const [mode, setMode] = useState<ArgsMode>("form");
  const [confirming, setConfirming] = useState(false);
  const request = useRequest();
  const annotations = tool.annotations ?? {};
  const destructive = annotations.readOnlyHint !== true && annotations.destructiveHint === true;

  function switchMode(next: ArgsMode) {
    // Carry the form values over so JSON mode starts from what was typed.
    if (next === "json" && mode === "form") {
      try {
        setJson(JSON.stringify(toArguments(tool.inputSchema, values), null, 2));
      } catch {
        // Incomplete form: keep the previous JSON text.
      }
    }
    setMode(next);
  }

  function buildArgs(): Record<string, unknown> {
    if (mode === "json") {
      const args = JSON.parse(json) as unknown;
      if (!args || typeof args !== "object" || Array.isArray(args)) {
        throw new Error("인자는 JSON 객체여야 합니다.");
      }
      return args as Record<string, unknown>;
    }
    return toArguments(tool.inputSchema, values);
  }

  function runTool() {
    let args;
    try {
      args = buildArgs();
    } catch (e) {
      return request.fail((e as Error).message);
    }
    // Spec: show inputs and confirm before running tools marked destructive.
    if (destructive && !confirming) return setConfirming(true);
    setConfirming(false);
    void request.run("tools/call", { name: tool.name, arguments: args });
  }

  const hints = HINTS.filter(([key]) => annotations[key] !== undefined);

  return (
    <>
      <DetailHeader
        title={tool.title ?? annotations.title ?? tool.name}
        subtitle={tool.name}
        description={tool.description}
        icons={tool.icons}
      />
      {hints.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {hints.map(([key, label]) => (
            <Badge
              key={key}
              variant={key === "destructiveHint" && annotations[key] ? "destructive" : "outline"}
              className={annotations[key] ? undefined : "line-through opacity-60"}
            >
              {label}
            </Badge>
          ))}
          <span className="text-xs text-muted-foreground">서버가 보고한 힌트 (신뢰하지 않음)</span>
        </div>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="shrink-0 text-sm font-medium">인자</h3>
          <div className="flex gap-1">
            {(
              [
                ["form", "폼"],
                ["json", "JSON"],
                ["schema", "스키마"],
              ] as const
            ).map(([value, label]) => (
              <Button
                key={value}
                variant={mode === value ? "secondary" : "ghost"}
                size="xs"
                onClick={() => switchMode(value)}
              >
                {value === "schema" && <Braces />}
                {label}
              </Button>
            ))}
          </div>
        </div>
        {mode === "schema" ? (
          <div className="flex flex-col gap-3">
            <h4 className="text-xs font-medium text-muted-foreground">inputSchema</h4>
            <JsonView value={tool.inputSchema} />
            {tool.outputSchema && (
              <>
                <h4 className="text-xs font-medium text-muted-foreground">outputSchema</h4>
                <JsonView value={tool.outputSchema} />
              </>
            )}
          </div>
        ) : mode === "json" ? (
          <Textarea
            value={json}
            onChange={(e) => setJson(e.target.value)}
            aria-label="인자 JSON"
            className="min-h-40 font-mono text-xs"
          />
        ) : (
          <SchemaForm schema={tool.inputSchema} values={values} onChange={setValues} />
        )}

        {confirming ? (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm"
          >
            <p className="flex items-center gap-1.5 font-medium text-destructive">
              <TriangleAlert className="size-4" />
              이 Tool은 destructive로 표시되어 있습니다. 실행할까요?
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="destructive" onClick={runTool}>
                실행
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                취소
              </Button>
            </div>
          </div>
        ) : (
          <Button
            className="w-fit"
            onClick={runTool}
            disabled={mode === "schema" || request.state.status === "loading"}
          >
            <Play />
            Tool 실행
          </Button>
        )}
      </section>
      <RequestResult request={request} />
    </>
  );
}

/* --------------------------------- Resources -------------------------------- */

const TEMPLATE_PREFIX = "template:";

export function ResourcesPanel({
  resources,
  templates,
}: {
  resources: McpResource[];
  templates: McpResourceTemplate[];
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const resource = resources.find((r) => r.uri === selected) ?? null;
  const template = selected?.startsWith(TEMPLATE_PREFIX)
    ? templates.find((t) => TEMPLATE_PREFIX + t.uriTemplate === selected) ?? null
    : null;

  return (
    <MasterDetail
      list={
        <div className="flex flex-col gap-4">
          <ItemList
            heading="Resources"
            items={resources.map((r) => ({
              id: r.uri,
              title: r.title ?? r.name,
              subtitle: r.uri,
            }))}
            selectedId={selected}
            onSelect={setSelected}
            emptyText="Resource가 없습니다."
          />
          <ItemList
            heading="Resource Templates"
            items={templates.map((t) => ({
              id: TEMPLATE_PREFIX + t.uriTemplate,
              title: t.title ?? t.name,
              subtitle: t.uriTemplate,
            }))}
            selectedId={selected}
            onSelect={setSelected}
            emptyText="Resource Template이 없습니다."
          />
        </div>
      }
      detail={
        resource ? (
          <ResourceDetail key={resource.uri} resource={resource} />
        ) : template ? (
          <TemplateDetail key={template.uriTemplate} template={template} />
        ) : (
          <EmptyDetail>왼쪽에서 Resource를 선택하세요.</EmptyDetail>
        )
      }
    />
  );
}

function ResourceDetail({ resource }: { resource: McpResource }) {
  const request = useRequest();
  const session = useSession();
  const subscribed = session.subscriptions.includes(resource.uri);
  const updatedAt = session.resourceUpdates[resource.uri];
  const [subscribeError, setSubscribeError] = useState<string | null>(null);
  const read = () => void request.run("resources/read", { uri: resource.uri });

  // Re-read automatically when the server says a subscribed resource changed.
  const readRef = useRef(read);
  useEffect(() => {
    readRef.current = read;
  });
  const seenUpdate = useRef(updatedAt);
  useEffect(() => {
    if (updatedAt && updatedAt !== seenUpdate.current) {
      seenUpdate.current = updatedAt;
      if (subscribed) readRef.current();
    }
  }, [updatedAt, subscribed]);

  async function toggle() {
    setSubscribeError(null);
    try {
      await session.toggleSubscription(resource.uri);
    } catch (e) {
      setSubscribeError((e as Error).message);
    }
  }

  return (
    <>
      <DetailHeader
        title={resource.title ?? resource.name}
        subtitle={resource.name}
        description={resource.description}
        icons={resource.icons}
        badges={
          <>
            {resource.mimeType && <Badge variant="outline">{resource.mimeType}</Badge>}
            {resource.size !== undefined && (
              <Badge variant="outline">{resource.size.toLocaleString()} bytes</Badge>
            )}
            {updatedAt && (
              <Badge variant="secondary">
                업데이트됨 {new Date(updatedAt).toLocaleTimeString()}
              </Badge>
            )}
          </>
        }
      />
      <code className="rounded-md bg-muted px-2 py-1 font-mono text-xs break-all">
        {resource.uri}
      </code>
      <div className="flex flex-wrap gap-2">
        <Button onClick={read} disabled={request.state.status === "loading"}>
          <Play />
          Resource 읽기
        </Button>
        {session.supportsSubscribe && (
          <Button variant={subscribed ? "secondary" : "outline"} onClick={toggle}>
            {subscribed ? <BellOff /> : <Bell />}
            {subscribed ? "구독 해제" : "변경 구독"}
          </Button>
        )}
      </div>
      {subscribeError && <p className="text-sm text-destructive">{subscribeError}</p>}
      <RequestResult request={request} />
    </>
  );
}

/** Variable names in an RFC 6570 template, e.g. `{path}`, `{+path}`, `{a,b}`. */
function templateVariables(uriTemplate: string) {
  const names = [...uriTemplate.matchAll(/\{[+#./;?&]?([^}]+)\}/g)].flatMap((m) =>
    m[1].split(",").map((v) => v.replace(/\*$|:\d+$/, "")),
  );
  return [...new Set(names)];
}

function expandTemplate(uriTemplate: string, values: FormValues) {
  return uriTemplate.replace(/\{([+#./;?&]?)([^}]+)\}/g, (_, op: string, names: string) =>
    names
      .split(",")
      .map((n) => {
        const value = String(values[n.replace(/\*$|:\d+$/, "")] ?? "");
        // Reserved expansion ({+var}, {#var}) keeps "/" and friends.
        return op === "+" || op === "#" ? encodeURI(value) : encodeURIComponent(value);
      })
      .join(","),
  );
}

function TemplateDetail({ template }: { template: McpResourceTemplate }) {
  const variables = templateVariables(template.uriTemplate);
  const schema: JsonSchema = {
    type: "object",
    properties: Object.fromEntries(variables.map((v) => [v, { type: "string" as const }])),
    required: variables,
  };
  const [values, setValues] = useState<FormValues>(() => initialValues(schema));
  const request = useRequest();
  const completer = useCompleter({ type: "ref/resource", uri: template.uriTemplate });

  function read() {
    try {
      toArguments(schema, values);
    } catch (e) {
      return request.fail((e as Error).message);
    }
    void request.run("resources/read", { uri: expandTemplate(template.uriTemplate, values) });
  }

  return (
    <>
      <DetailHeader
        title={template.title ?? template.name}
        subtitle={template.name}
        description={template.description}
        badges={<Badge variant="secondary">Template</Badge>}
      />
      <code className="rounded-md bg-muted px-2 py-1 font-mono text-xs break-all">
        {template.uriTemplate}
      </code>
      <SchemaForm schema={schema} values={values} onChange={setValues} completer={completer} />
      <Button className="w-fit" onClick={read} disabled={request.state.status === "loading"}>
        <Play />
        Resource 읽기
      </Button>
      <RequestResult request={request} />
    </>
  );
}

/* ---------------------------------- Prompts --------------------------------- */

export function PromptsPanel({ prompts }: { prompts: McpPrompt[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const prompt = prompts.find((p) => p.name === selected) ?? null;

  return (
    <MasterDetail
      list={
        <ItemList
          items={prompts.map((p) => ({ id: p.name, title: p.name, subtitle: p.description }))}
          selectedId={selected}
          onSelect={setSelected}
          emptyText="이 서버는 Prompt를 제공하지 않습니다."
        />
      }
      detail={
        prompt ? (
          <PromptDetail key={prompt.name} prompt={prompt} />
        ) : (
          <EmptyDetail>왼쪽에서 Prompt를 선택하세요.</EmptyDetail>
        )
      }
    />
  );
}

function PromptDetail({ prompt }: { prompt: McpPrompt }) {
  // Prompt arguments are always strings in MCP.
  const schema: JsonSchema = {
    type: "object",
    properties: Object.fromEntries(
      (prompt.arguments ?? []).map((a) => [
        a.name,
        { type: "string" as const, description: a.description },
      ]),
    ),
    required: (prompt.arguments ?? []).filter((a) => a.required).map((a) => a.name),
  };
  const [values, setValues] = useState<FormValues>(() => initialValues(schema));
  const request = useRequest();
  const completer = useCompleter({ type: "ref/prompt", name: prompt.name });

  function get() {
    let args;
    try {
      args = toArguments(schema, values);
    } catch (e) {
      return request.fail((e as Error).message);
    }
    void request.run("prompts/get", { name: prompt.name, arguments: args });
  }

  return (
    <>
      <DetailHeader
        title={prompt.title ?? prompt.name}
        subtitle={prompt.name}
        description={prompt.description}
      />
      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-medium">인자</h3>
        <SchemaForm schema={schema} values={values} onChange={setValues} completer={completer} />
        <Button className="w-fit" onClick={get} disabled={request.state.status === "loading"}>
          <Play />
          Prompt 가져오기
        </Button>
      </section>
      <RequestResult request={request} />
    </>
  );
}
