import { json, run } from "@/lib/http";
import { accountFromRequest, sessionView } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return run(async () => {
    const account = await accountFromRequest(request);
    return json(sessionView(account));
  });
}
