import { authorizeBoard, readJson } from "@/lib/guard";
import { json, run } from "@/lib/http";
import { loadStaffSchedule, saveStaffSchedule } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return run(async () => {
    const auth = await authorizeBoard(request);
    if (auth instanceof Response) return auth;
    return json(await loadStaffSchedule(auth.space, auth.location));
  });
}

export function PUT(request: Request) {
  return run(async () => {
    const auth = await authorizeBoard(request);
    if (auth instanceof Response) return auth;
    const body = (await readJson(request)) as { schedule?: unknown };
    return json(await saveStaffSchedule(auth.space, auth.location, body.schedule));
  });
}
