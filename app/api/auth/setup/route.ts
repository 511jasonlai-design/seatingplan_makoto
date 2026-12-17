import { readJson, rejectCrossSite } from "@/lib/guard";
import { fail, json, run } from "@/lib/http";
import { noteHit, tooManyHits } from "@/lib/limits";
import { clientAddress, createFirstAccount, openSession, requestIsSecure, sessionCookie } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return run(async () => {
    const crossSite = rejectCrossSite(request);
    if (crossSite) return crossSite;
    const address = clientAddress(request);
    if (tooManyHits(`setup:${address}`, 5, 60 * 60 * 1000)) {
      return fail("試行が多すぎます。しばらくしてからもう一度お試しください", 429);
    }
    const body = (await readJson(request)) as { username?: unknown; password?: unknown };
    const username = typeof body.username === "string" ? body.username : "";
    const password = typeof body.password === "string" ? body.password : "";
    try {
      const account = await createFirstAccount(username, password);
      const token = await openSession(account.id);
      return json({ username: account.username }, 201, {
        "set-cookie": sessionCookie(token, requestIsSecure(request)),
      });
    } catch (error) {
      noteHit(`setup:${address}`, 60 * 60 * 1000);
      throw error;
    }
  });
}
