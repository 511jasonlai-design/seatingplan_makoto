import { authorizeBoard } from "@/lib/guard";
import { json, run } from "@/lib/http";
import { listDays } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return run(async () => {
    const auth = await authorizeBoard(request);
    if (auth instanceof Response) return auth;
    const days = await listDays(auth.space, auth.location);
    return json({ days });
  });
}
