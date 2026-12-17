import { requireIdentity } from "../../cursor/identity.js";
import { ensureReady } from "./seed";
import type { DataSpace } from "./types";
import { ValidationError } from "./validate";
import { fail } from "./http";

export type Auth = { space: DataSpace };

// One shared board for every signed-in viewer the app gate admits.
// Preview hosts use a separate data space so they do not read or write production rows.
export async function authorize(request: Request): Promise<Auth | Response> {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  if (request.method !== "GET" && request.method !== "HEAD") {
    const site = request.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") return fail("拒否しました", 403);
    if (!site) {
      const origin = request.headers.get("origin");
      if (!origin || origin === "null") return fail("拒否しました", 403);
    }
  }
  const space: DataSpace = identity.stage === "preview" ? "preview" : "production";
  await ensureReady(space);
  return { space };
}

export async function readJson(request: Request, max = 700_000): Promise<unknown> {
  const advertised = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(advertised) && advertised > max) throw new ValidationError("データが大きすぎます");
  const text = await request.text();
  if (text.length > max) throw new ValidationError("データが大きすぎます");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ValidationError("データの形式が正しくありません");
  }
}
