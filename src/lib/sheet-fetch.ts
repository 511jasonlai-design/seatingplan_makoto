import { allowedSheetHost, sheetExportUrl, spreadsheetIdFromUrl } from "./sheet-url";
import { ValidationError } from "./validate";

const MAX_BYTES = 8_000_000;

export async function downloadPublicSheet(pageUrl: string): Promise<Buffer> {
  const id = spreadsheetIdFromUrl(pageUrl);
  if (!id) throw new ValidationError("GoogleスプレッドシートのURLを貼ってください");
  let current = sheetExportUrl(id);
  for (let hop = 0; hop < 5; hop += 1) {
    const response = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!response) throw new ValidationError("表計算を取得できませんでした");
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new ValidationError("表計算を取得できませんでした");
      const next = new URL(location, current);
      if (next.protocol !== "https:" || !allowedSheetHost(next.hostname)) {
        throw new ValidationError("表計算を取得できませんでした");
      }
      current = next.toString();
      continue;
    }
    if (!response.ok) {
      throw new ValidationError("表計算を取得できませんでした。リンクを知っている全員が閲覧できるように共有してください");
    }
    const type = response.headers.get("content-type") ?? "";
    if (type.includes("text/html")) {
      throw new ValidationError("表計算を読み取れません。リンクを知っている全員が閲覧できるように共有してください");
    }
    const buffer = await readLimited(response);
    if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      throw new ValidationError("表計算を読み取れません。リンクを知っている全員が閲覧できるように共有してください");
    }
    return buffer;
  }
  throw new ValidationError("表計算を取得できませんでした");
}

async function readLimited(response: Response): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) throw new ValidationError("表計算を取得できませんでした");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new ValidationError("ファイルが大きすぎます");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
