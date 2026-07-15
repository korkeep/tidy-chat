import {
  deleteConversation,
  getMessages,
  parseTime,
  updateConversation,
} from "@/lib/db/conversations";
import {
  checkSameOrigin,
  errorResponse,
  HttpError,
  readJsonBody,
  requireUuid,
} from "@/lib/db/http";

/** Messages of one conversation, in order. */
export async function GET(request: Request, ctx: RouteContext<"/api/data/conversations/[id]">) {
  try {
    checkSameOrigin(request);
    const { id } = await ctx.params;
    return Response.json({ messages: await getMessages(requireUuid(id)) });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Renames a conversation and/or moves its `updatedAt`. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/data/conversations/[id]">) {
  try {
    const body = await readJsonBody(request);
    const { id } = await ctx.params;
    const title = body.title;
    if (title !== undefined && (typeof title !== "string" || !title.trim())) {
      throw new HttpError("title은 비어 있지 않은 문자열이어야 합니다.", 400);
    }
    await updateConversation(requireUuid(id), {
      title: title?.trim(),
      updatedAt: body.updatedAt === undefined ? undefined : parseTime(body.updatedAt, "updatedAt"),
    });
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/data/conversations/[id]">) {
  try {
    checkSameOrigin(request);
    const { id } = await ctx.params;
    await deleteConversation(requireUuid(id));
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
