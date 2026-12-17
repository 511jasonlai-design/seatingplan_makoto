import { readJson, rejectCrossSite } from "@/lib/guard";
import { fail, json, run } from "@/lib/http";
import { requestMayBootstrap } from "@/lib/owner-bootstrap";
import { usernameKey } from "@/lib/passwords";
import {
  clientAddress,
  createFirstAccount,
  loginAccount,
  loginBlocked,
  openSession,
  recordLoginFailure,
  requestIsSecure,
  sessionCookie,
} from "@/lib/session";
import { decideSetup, LOGIN_FAILED, LOGIN_LOCKED, SETUP_ALREADY_DONE, SETUP_CODE_MISMATCH, SETUP_CONFIRM_MISMATCH } from "@/lib/setup-flow";
import { canonSetupCode, setupTokenMatches } from "@/lib/setup-token";
import { ValidationError } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return run(async () => {
    const crossSite = rejectCrossSite(request);
    if (crossSite) return crossSite;
    const body = (await readJson(request)) as {
      username?: unknown;
      password?: unknown;
      confirm?: unknown;
      setupCode?: unknown;
    };
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const confirm = typeof body.confirm === "string" ? body.confirm : "";
    const setupCode = typeof body.setupCode === "string" ? body.setupCode : "";
    const setupAttempt = canonSetupCode(setupCode) !== "";
    const address = clientAddress(request);
    const userKey = username ? usernameKey(username).slice(0, 40) : "blank";
    if (await loginBlocked(userKey, address)) {
      return fail(LOGIN_LOCKED, 429);
    }
    if (setupAttempt && confirm !== password) {
      return fail(SETUP_CONFIRM_MISMATCH, 400);
    }
    const account = await loginAccount(username, password);
    if (account) {
      const token = await openSession(account.id);
      return json({ username: account.username, role: account.role }, 200, {
        "set-cookie": sessionCookie(token, requestIsSecure(request)),
      });
    }
    if (setupAttempt) {
      const tokenOk = setupTokenMatches(setupCode);
      const ownerOk = tokenOk ? false : await requestMayBootstrap(request);
      const outcome = decideSetup({
        blocked: false,
        setupAttempt,
        confirmMatches: true,
        loggedIn: false,
        tokenOk,
        ownerOk,
        created: false,
      });
      if (outcome === "bad-code") {
        await recordLoginFailure(userKey, address);
        return fail(SETUP_CODE_MISMATCH, 401);
      }
      try {
        const created = await createFirstAccount(username, password);
        if (created) {
          const token = await openSession(created.id);
          return json({ username: created.username, role: created.role }, 200, {
            "set-cookie": sessionCookie(token, requestIsSecure(request)),
          });
        }
        return fail(SETUP_ALREADY_DONE, 409);
      } catch (error) {
        if (error instanceof ValidationError) throw error;
        await recordLoginFailure(userKey, address);
        throw error;
      }
    }
    await recordLoginFailure(userKey, address);
    return fail(LOGIN_FAILED, 401);
  });
}
