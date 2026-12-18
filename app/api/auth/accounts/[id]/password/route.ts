import { authorize, readJson } from "@/lib/guard";
import { fail, json, run } from "@/lib/http";
import { isAdmin, resetPassword } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export function POST(request: Request, ctx: Ctx) {
  return run(async () => {
    const auth = await authorize(request);
    if (auth instanceof Response) return auth;
    if (!isAdmin(auth.account)) return fail("この操作は管理者だけができます", 403);
    const { id } = await ctx.params;
    if (!/^acct[a-f0-9]{32}$/.test(id)) return fail("そのアカウントはありません", 404);
    if (id === auth.account.id) return fail("自分のパスワードは「パスワードを変更」から変えてください", 400);
    const body = (await readJson(request)) as { password?: unknown };
    const password = typeof body.password === "string" ? body.password : "";
    await resetPassword(id, password);
    return json({ ok: true });
  });
}
