import { authorizeBoard, readJson } from "@/lib/guard";
import { fail, json, run } from "@/lib/http";
import { loadSchedule, saveSchedule } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return run(async () => {
    const auth = await authorizeBoard(request);
    if (auth instanceof Response) return auth;
    return json(await loadSchedule(auth.space, auth.location));
  });
}

export function PUT(request: Request) {
  return run(async () => {
    const auth = await authorizeBoard(request);
    if (auth instanceof Response) return auth;
    const body = (await readJson(request)) as { schedule?: unknown; version?: unknown; force?: unknown };
    const version = Number(body.version);
    if (!Number.isInteger(version) || version < 0) return fail("予定を保存できません", 400);
    const saved = await saveSchedule(auth.space, auth.location, body.schedule, version, body.force === true);
    if ("conflict" in saved) return fail("別の端末で予定が更新されています", 409);
    return json(saved);
  });
}
