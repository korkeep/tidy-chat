import { downloadAsset, parseAssetPath } from "@/lib/db/assets";
import { checkSameOrigin, errorResponse, HttpError } from "@/lib/db/http";

/** Serves an image / audio file a tool returned during a chat reply. */
export async function GET(request: Request, ctx: RouteContext<"/api/data/assets/[...path]">) {
  try {
    checkSameOrigin(request);
    const path = parseAssetPath((await ctx.params).path);
    if (!path) throw new HttpError("잘못된 파일 경로입니다.", 400);
    const file = await downloadAsset(path);
    if (!file) throw new HttpError("파일을 찾을 수 없습니다.", 404);
    return new Response(file, {
      headers: {
        "Content-Type": file.type || "application/octet-stream",
        // Paths are random and never overwritten.
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
