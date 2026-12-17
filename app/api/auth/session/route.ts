import { json, run } from "@/lib/http";
import { accountCount, accountFromRequest } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return run(async () => {
    const account = await accountFromRequest(request);
    if (account) return json({ setupRequired: false, username: account.username });
    const count = await accountCount();
    return json({ setupRequired: count === 0, username: null });
  });
}
