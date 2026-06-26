import { JsonView } from "@/components/inspector/json-view";
import { Badge } from "@/components/ui/badge";
import type { ServerCapabilities } from "@/lib/mcp/types";

/** What the Inspector declares to every server (see session-manager.ts). */
const CLIENT_CAPABILITIES = {
  sampling: {},
  elicitation: { form: {}, url: {} },
  roots: { listChanged: true },
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] items-start gap-3 py-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

export function ServerInfoPanel({
  capabilities,
  roots,
}: {
  capabilities: ServerCapabilities;
  roots: string[];
}) {
  const { serverInfo, era } = capabilities;
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 p-4 md:p-6">
      <dl className="divide-y">
        <Row label="서버">
          {serverInfo.title ?? serverInfo.name}{" "}
          <span className="text-muted-foreground">
            ({serverInfo.name} v{serverInfo.version})
          </span>
        </Row>
        <Row label="프로토콜 버전">
          <code className="font-mono">{capabilities.protocolVersion}</code>
        </Row>
        <Row label="프로토콜 세대">
          <Badge variant={era === "modern" ? "default" : "secondary"}>
            {era === "modern"
              ? "2026-07-28 (server/discover)"
              : era === "legacy"
                ? "2025 이전 (initialize)"
                : "알 수 없음"}
          </Badge>
        </Row>
        <Row label="Roots">
          {roots.length ? (
            <ul className="font-mono text-xs">
              {roots.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          ) : (
            <span className="text-muted-foreground">없음 (서버 편집에서 추가)</span>
          )}
        </Row>
      </dl>

      {capabilities.instructions && (
        <section className="flex flex-col gap-1.5">
          <h3 className="text-sm font-medium">
            Instructions{" "}
            <span className="text-xs font-normal text-muted-foreground">(서버 제공, 신뢰하지 않음)</span>
          </h3>
          <p className="rounded-lg border bg-muted/30 p-3 text-sm whitespace-pre-wrap">
            {capabilities.instructions}
          </p>
        </section>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <section className="flex min-w-0 flex-col gap-1.5">
          <h3 className="text-sm font-medium">서버 capabilities</h3>
          <JsonView value={capabilities.declared} className="max-h-80" />
        </section>
        <section className="flex min-w-0 flex-col gap-1.5">
          <h3 className="text-sm font-medium">클라이언트 capabilities</h3>
          <JsonView value={CLIENT_CAPABILITIES} className="max-h-80" />
        </section>
      </div>
    </div>
  );
}
