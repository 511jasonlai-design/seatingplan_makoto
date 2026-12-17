import { authorize, readJson } from "@/lib/guard";
import { fail, json, run } from "@/lib/http";
import { dismissDemo, wipeDemo } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return run(async () => {
    const auth = await authorize(request);
    if (auth instanceof Response) return auth;
    const body = (await readJson(request)) as { action?: unknown };
    if (body.action === "dismiss") {
      await dismissDemo(auth.space);
      return json({ ok: true });
    }
    if (body.action === "wipe") {
      await wipeDemo(auth.space);
      return json({ ok: true });
    }
    return fail("操作が正しくありません", 400);
  });
}
