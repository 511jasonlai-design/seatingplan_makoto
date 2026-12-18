import { readJson, rejectCrossSite } from "@/lib/guard";
import { fail, json, run } from "@/lib/http";
import { requestIsAppOwner } from "@/lib/owner-bootstrap";
import { openSession, requestIsSecure, resetAdminAccount, sessionCookie } from "@/lib/session";
import { OWNER_RESET_FORBIDDEN, SETUP_CONFIRM_MISMATCH } from "@/lib/setup-flow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return run(async () => {
    const crossSite = rejectCrossSite(request);
    if (crossSite) return crossSite;
    const body = (await readJson(request)) as { username?: unknown; password?: unknown; confirm?: unknown };
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const confirm = typeof body.confirm === "string" ? body.confirm : "";
    if (confirm !== password) return fail(SETUP_CONFIRM_MISMATCH, 400);
    if (!(await requestIsAppOwner(request))) return fail(OWNER_RESET_FORBIDDEN, 403);
    const account = await resetAdminAccount(username, password);
    const token = await openSession(account.id);
    return json({ username: account.username, role: account.role }, 200, {
      "set-cookie": sessionCookie(token, requestIsSecure(request)),
    });
  });
}
