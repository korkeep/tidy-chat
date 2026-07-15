import { setActiveConversation } from "@/lib/db/conversations";
import { errorResponse, readJsonBody, requireUuid } from "@/lib/db/http";

/** Remembers which conversation was open (`null` = a new, unsaved chat). */
export async function PUT(request: Request) {
  try {
    const body = await readJsonBody(request);
    await setActiveConversation(body.id === null ? null : requireUuid(body.id));
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
