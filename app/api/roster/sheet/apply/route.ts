import { authorizeBoard, readJson } from "@/lib/guard";
import { json, run } from "@/lib/http";
import { sanitizeSheetPayload } from "@/lib/sheet-parse";
import { applySheetImport } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return run(async () => {
    const auth = await authorizeBoard(request);
    if (auth instanceof Response) return auth;
    const payload = sanitizeSheetPayload(await readJson(request));
    const result = await applySheetImport(auth.space, auth.location, payload);
    return json(result);
  });
}
