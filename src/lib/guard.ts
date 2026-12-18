import { getIdentity } from "../../cursor/identity.js";
import { fail } from "./http";
import { locationFromRequest, type LocationId } from "./locations";
import { ensureReady } from "./seed";
import { accountFromRequest, type Account } from "./session";
import type { DataSpace } from "./types";
import { ValidationError } from "./validate";

export type Auth = { space: DataSpace; account: Account };
export type LocatedAuth = Auth & { location: LocationId };

export function dataSpaceFromIdentity(identity: { verified: boolean; stage?: string }): DataSpace {
  return identity.verified && identity.stage === "preview" ? "preview" : "production";
}

export function rejectCrossSite(request: Request): Response | null {
  if (request.method === "GET" || request.method === "HEAD") return null;
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return fail("拒否しました", 403);
  if (!site) {
    const origin = request.headers.get("origin");
    if (!origin || origin === "null") return fail("拒否しました", 403);
  }
  return null;
}

export async function authorize(request: Request): Promise<Auth | Response> {
  const crossSite = rejectCrossSite(request);
  if (crossSite) return crossSite;
  const account = await accountFromRequest(request);
  if (!account) return fail("ログインが必要です", 401);
  const identity = await getIdentity(request);
  const space = dataSpaceFromIdentity(identity);
  await ensureReady(space);
  return { space, account };
}

export async function authorizeBoard(request: Request): Promise<LocatedAuth | Response> {
  const auth = await authorize(request);
  if (auth instanceof Response) return auth;
  const location = locationFromRequest(request);
  if (!location) return fail("拠点が正しくありません", 400);
  return { space: auth.space, location, account: auth.account };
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
