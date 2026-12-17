import { authorizeBoard, readJson } from "@/lib/guard";
import { fail, json, run } from "@/lib/http";
import { loadSettings, saveSettings } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return run(async () => {
    const auth = await authorizeBoard(request);
    if (auth instanceof Response) return auth;
    const { settings, version } = await loadSettings(auth.space, auth.location);
    return json({ settings, version });
  });
}

export function PUT(request: Request) {
  return run(async () => {
    const auth = await authorizeBoard(request);
    if (auth instanceof Response) return auth;
    const body = (await readJson(request)) as { settings?: unknown; version?: unknown; force?: unknown };
    const version = Number(body.version);
    if (!Number.isInteger(version) || version < 1) return fail("設定を保存できません", 400);
    const saved = await saveSettings(auth.space, auth.location, body.settings, version, body.force === true);
    if ("conflict" in saved) return fail("別の端末で設定が更新されています", 409);
    return json(saved);
  });
}
