import "server-only";

// Shared checks for the `/api/data/*` Route Handlers. There is no login: the
// data is shared by everyone who can reach the app, so these only stop other
// sites from reading or changing it through the visitor's browser.

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Rejects requests a browser marks as coming from another site. */
export function checkSameOrigin(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    throw new HttpError("다른 출처의 요청은 허용되지 않습니다.", 403);
  }
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) {
    throw new HttpError("다른 출처의 요청은 허용되지 않습니다.", 403);
  }
}

/**
 * Same-origin check plus a JSON body. Requiring `application/json` forces a
 * CORS preflight for cross-origin callers.
 */
export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  checkSameOrigin(request);
  if (!request.headers.get("content-type")?.includes("application/json")) {
    throw new HttpError("Content-Type은 application/json이어야 합니다.", 415);
  }
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError("요청 본문이 올바른 JSON 객체가 아닙니다.", 400);
  }
  return body as Record<string, unknown>;
}

export function errorResponse(e: unknown) {
  if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
  console.error("Data API failed", e);
  const message = e instanceof Error ? e.message : String(e);
  return Response.json({ error: message }, { status: 500 });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID.test(v);
}

export function requireUuid(v: unknown, what = "id") {
  if (!isUuid(v)) throw new HttpError(`${what}가 올바른 UUID가 아닙니다.`, 400);
  return v;
}
