import { authorize } from "@/lib/guard";
import { fail, json, run } from "@/lib/http";
import { deleteAccount, isAdmin } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export function DELETE(request: Request, ctx: Ctx) {
  return run(async () => {
    const auth = await authorize(request);
    if (auth instanceof Response) return auth;
    if (!isAdmin(auth.account)) return fail("この操作は管理者だけができます", 403);
    const { id } = await ctx.params;
    if (!/^acct[a-f0-9]{32}$/.test(id)) return fail("そのアカウントはありません", 404);
    await deleteAccount(id, auth.account.id);
    return json({ ok: true });
  });
}
