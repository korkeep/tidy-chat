import { parseMessages, parseTime, saveMessages } from "@/lib/db/conversations";
import { errorResponse, isUuid, HttpError, readJsonBody, requireUuid } from "@/lib/db/http";

/** Saves changed messages (`upserts`) and removes deleted ones (`deletes`). */
export async function PUT(
  request: Request,
  ctx: RouteContext<"/api/data/conversations/[id]/messages">,
) {
  try {
    const body = await readJsonBody(request);
    const { id } = await ctx.params;
    const deletes = body.deletes ?? [];
    if (!Array.isArray(deletes) || !deletes.every(isUuid)) {
      throw new HttpError("deletes는 UUID 배열이어야 합니다.", 400);
    }
    await saveMessages(
      requireUuid(id),
      parseMessages(body.upserts ?? []),
      deletes,
      parseTime(body.updatedAt, "updatedAt"),
    );
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
