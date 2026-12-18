import { authorize, readJson, rejectCrossSite } from "@/lib/guard";
import { json, run } from "@/lib/http";
import { changePassword, openSession, requestIsSecure, sessionCookie } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return run(async () => {
    const crossSite = rejectCrossSite(request);
    if (crossSite) return crossSite;
    const auth = await authorize(request);
    if (auth instanceof Response) return auth;
    const body = (await readJson(request)) as { currentPassword?: unknown; nextPassword?: unknown };
    const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
    const nextPassword = typeof body.nextPassword === "string" ? body.nextPassword : "";
    await changePassword(auth.account.id, currentPassword, nextPassword);
    const token = await openSession(auth.account.id);
    return json({ ok: true }, 200, { "set-cookie": sessionCookie(token, requestIsSecure(request)) });
  });
}
