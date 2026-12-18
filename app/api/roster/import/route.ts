import { authorizeBoard, readJson } from "@/lib/guard";
import { fail, json, run } from "@/lib/http";
import { importPeople } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return run(async () => {
    const auth = await authorizeBoard(request);
    if (auth instanceof Response) return auth;
    const body = (await readJson(request)) as { kind?: unknown; mode?: unknown; text?: unknown };
    const kind = body.kind === "staff" ? "staff" : body.kind === "user" ? "user" : null;
    if (!kind) return fail("種別が正しくありません", 400);
    const mode = body.mode === "replace" ? "replace" : "append";
    if (typeof body.text !== "string") return fail("一覧を貼り付けてください", 400);
    const result = await importPeople(auth.space, auth.location, kind, mode, body.text);
    return json(result);
  });
}
