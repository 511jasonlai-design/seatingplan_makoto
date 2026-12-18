import { authorizeBoard } from "@/lib/guard";
import { fail, json, run } from "@/lib/http";
import { allowBurst } from "@/lib/limits";
import { downloadPublicSheet } from "@/lib/sheet-fetch";
import { parseWorkbook } from "@/lib/sheet-parse";
import { loadSettings } from "@/lib/store";
import { ValidationError } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 8_000_000;

export function POST(request: Request) {
  return run(async () => {
    const auth = await authorizeBoard(request);
    if (auth instanceof Response) return auth;
    if (!allowBurst(`sheet-preview:${auth.space}:${auth.location}`, 20, 60_000)) {
      return fail("取り込みが続いています。少し待ってからもう一度お試しください", 400);
    }
    const buffer = await readWorkbook(request);
    const { settings } = await loadSettings(auth.space, auth.location);
    const parsed = await parseWorkbook(buffer, settings.slots);
    return json(parsed);
  });
}

async function readWorkbook(request: Request): Promise<Buffer> {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new ValidationError("Excelファイルを選んでください");
    if (file.size <= 0 || file.size > MAX_BYTES) throw new ValidationError("ファイルの大きさを確認してください");
    return Buffer.from(await file.arrayBuffer());
  }
  const text = await request.text();
  if (text.length > 4000) throw new ValidationError("URLを確認してください");
  let body: unknown;
  try {
    body = JSON.parse(text) as unknown;
  } catch {
    throw new ValidationError("URLを確認してください");
  }
  const url = body && typeof body === "object" && "url" in body && typeof body.url === "string" ? body.url : "";
  return downloadPublicSheet(url);
}
