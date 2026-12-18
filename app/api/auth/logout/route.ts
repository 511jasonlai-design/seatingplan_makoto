import { rejectCrossSite } from "@/lib/guard";
import { json, run } from "@/lib/http";
import { clearSessionCookie, closeSession, requestIsSecure } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return run(async () => {
    const crossSite = rejectCrossSite(request);
    if (crossSite) return crossSite;
    await closeSession(request);
    return json({ ok: true }, 200, { "set-cookie": clearSessionCookie(requestIsSecure(request)) });
  });
}
