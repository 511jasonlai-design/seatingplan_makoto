import { authorizeBoard, readJson } from "@/lib/guard";
import { fail, json, run } from "@/lib/http";
import { updatePerson } from "@/lib/store";
import { ValidationError } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export function PATCH(request: Request, ctx: Ctx) {
  return run(async () => {
    const auth = await authorizeBoard(request);
    if (auth instanceof Response) return auth;
    const { id } = await ctx.params;
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) return fail("該当する人が見つかりません", 404);
    const body = (await readJson(request)) as { name?: unknown; number?: unknown; active?: unknown; duty?: unknown };
    const patch: { name?: string; number?: number | null; active?: boolean; duty?: unknown } = {};
    if (typeof body.name === "string") patch.name = body.name;
    if (body.number !== undefined) patch.number = parseNumber(body.number);
    if (typeof body.active === "boolean") patch.active = body.active;
    if (body.duty !== undefined) patch.duty = body.duty;
    const updated = await updatePerson(auth.space, auth.location, id, patch);
    return json(updated);
  });
}

function parseNumber(value: unknown): number | null {
  if (value === null || value === "") return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 9999) throw new ValidationError("番号は1から9999までです");
  return n;
}
