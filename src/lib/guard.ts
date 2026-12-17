import { getIdentity, requireTeamRole } from "../../cursor/identity.js";
import { fail } from "./http";
import { locationFromRequest, type LocationId } from "./locations";
import { ensureReady } from "./seed";
import type { DataSpace } from "./types";
import { ValidationError } from "./validate";

export type Auth = { space: DataSpace };
export type LocatedAuth = { space: DataSpace; location: LocationId };

type BoardCaller = {
  appVisibility?: string;
  kind?: string;
  teamRole?: string;
  userId?: number;
  ownerUserId?: number;
  ownerTeamId?: number;
};

// Signed-in people share one board: a private app's invited people, and a team
// app's members, admins, and admitted keys. A request with no sign-in is refused.
// Preview hosts use a separate data space when the token says so.
export function callerMayUseBoard(identity: BoardCaller): boolean {
  if (identity.appVisibility === "team") {
    return !(requireTeamRole(identity, ["admin", "member", "service"]) instanceof Response);
  }
  if (identity.appVisibility !== "private") return false;
  if (identity.kind === "person") return typeof identity.userId === "number";
  if (identity.kind === "key") {
    return typeof identity.ownerUserId === "number" || typeof identity.ownerTeamId === "number";
  }
  return false;
}

export function boardSpace(identity: BoardCaller & { verified: boolean; reason?: string; stage?: string }): DataSpace | null {
  if (!identity.verified) return null;
  if (!callerMayUseBoard(identity)) return null;
  return identity.stage === "preview" ? "preview" : "production";
}

export async function authorize(request: Request): Promise<Auth | Response> {
  const identity = await getIdentity(request);
  const space = boardSpace(identity);
  if (!space) return fail(identity.verified ? "記録を見る権限がありません" : "サインインが必要です", identity.verified ? 403 : 401);
  if (request.method !== "GET" && request.method !== "HEAD") {
    const site = request.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") return fail("拒否しました", 403);
    if (!site) {
      const origin = request.headers.get("origin");
      if (!origin || origin === "null") return fail("拒否しました", 403);
    }
  }
  await ensureReady(space);
  return { space };
}

export async function authorizeBoard(request: Request): Promise<LocatedAuth | Response> {
  const auth = await authorize(request);
  if (auth instanceof Response) return auth;
  const location = locationFromRequest(request);
  if (!location) return fail("拠点が正しくありません", 400);
  return { space: auth.space, location };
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
