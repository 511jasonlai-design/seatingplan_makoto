import { isIsoDate } from "@/lib/dates";
import { authorizeBoard, readJson } from "@/lib/guard";
import { fail, json, run } from "@/lib/http";
import { getDay, saveDay } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ date: string }> };

export function GET(request: Request, ctx: Ctx) {
  return run(async () => {
    const auth = await authorizeBoard(request);
    if (auth instanceof Response) return auth;
    const { date } = await ctx.params;
    if (!isIsoDate(date)) return fail("日付が正しくありません", 400);
    return json(await getDay(auth.space, auth.location, date));
  });
}

export function PUT(request: Request, ctx: Ctx) {
  return run(async () => {
    const auth = await authorizeBoard(request);
    if (auth instanceof Response) return auth;
    const { date } = await ctx.params;
    if (!isIsoDate(date)) return fail("日付が正しくありません", 400);
    const body = (await readJson(request)) as { slots?: unknown; version?: unknown; force?: unknown; temporary?: unknown; dailyDuties?: unknown };
    const version = Number(body.version);
    if (!Number.isInteger(version) || version < 0) return fail("保存できません", 400);
    const saved = await saveDay(auth.space, auth.location, date, body.slots, version, body.force === true, body.temporary, body.dailyDuties);
    if ("conflict" in saved) return fail("別の端末でこの日が更新されています", 409);
    return json(saved);
  });
}
