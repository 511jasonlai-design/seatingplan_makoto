import { readJson, rejectCrossSite } from "@/lib/guard";
import { fail, json, run } from "@/lib/http";
import { noteHit, tooManyHits } from "@/lib/limits";
import { clientAddress, loginAccount, openSession, requestIsSecure, sessionCookie } from "@/lib/session";
import { usernameKey } from "@/lib/passwords";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WINDOW = 15 * 60 * 1000;

export function POST(request: Request) {
  return run(async () => {
    const crossSite = rejectCrossSite(request);
    if (crossSite) return crossSite;
    const body = (await readJson(request)) as { username?: unknown; password?: unknown };
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const address = clientAddress(request);
    const userKey = username ? usernameKey(username).slice(0, 40) : "blank";
    if (tooManyHits(`login:ip:${address}`, 20, WINDOW) || tooManyHits(`login:name:${userKey}`, 8, WINDOW)) {
      return fail("試行が多すぎます。しばらくしてからもう一度お試しください", 429);
    }
    const account = username && password ? await loginAccount(username, password) : null;
    if (!account) {
      noteHit(`login:ip:${address}`, WINDOW);
      noteHit(`login:name:${userKey}`, WINDOW);
      return fail("ユーザー名またはパスワードが違います", 401);
    }
    const token = await openSession(account.id);
    return json({ username: account.username }, 200, {
      "set-cookie": sessionCookie(token, requestIsSecure(request)),
    });
  });
}
