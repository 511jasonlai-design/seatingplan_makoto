import { readJson, rejectCrossSite } from "@/lib/guard";
import { fail, json, run } from "@/lib/http";
import { usernameKey } from "@/lib/passwords";
import {
  clientAddress,
  createFirstAccount,
  loginAccount,
  loginBlocked,
  openSession,
  recordLoginFailure,
  requestIsSecure,
  sessionCookie,
} from "@/lib/session";
import { setupTokenMatches } from "@/lib/setup-token";
import { ValidationError } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return run(async () => {
    const crossSite = rejectCrossSite(request);
    if (crossSite) return crossSite;
    const body = (await readJson(request)) as { username?: unknown; password?: unknown; setupCode?: unknown };
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const setupCode = typeof body.setupCode === "string" ? body.setupCode : "";
    const address = clientAddress(request);
    const userKey = username ? usernameKey(username).slice(0, 40) : "blank";
    if (await loginBlocked(userKey, address)) {
      return fail("試行が多すぎます。しばらくしてからもう一度お試しください", 429);
    }
    const account = await loginAccount(username, password);
    if (account) {
      const token = await openSession(account.id);
      return json({ username: account.username, role: account.role }, 200, {
        "set-cookie": sessionCookie(token, requestIsSecure(request)),
      });
    }
    if (setupCode && setupTokenMatches(setupCode)) {
      try {
        const created = await createFirstAccount(username, password);
        if (created) {
          const token = await openSession(created.id);
          return json({ username: created.username, role: created.role }, 200, {
            "set-cookie": sessionCookie(token, requestIsSecure(request)),
          });
        }
      } catch (error) {
        await recordLoginFailure(userKey, address);
        if (error instanceof ValidationError) throw error;
        throw error;
      }
    }
    await recordLoginFailure(userKey, address);
    return fail("ユーザー名またはパスワードが違います", 401);
  });
}
