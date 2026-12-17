import { authorize, readJson } from "@/lib/guard";
import { json, run } from "@/lib/http";
import { createAccount, listAccounts } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return run(async () => {
    const auth = await authorize(request);
    if (auth instanceof Response) return auth;
    const accounts = await listAccounts();
    return json({ accounts });
  });
}

export function POST(request: Request) {
  return run(async () => {
    const auth = await authorize(request);
    if (auth instanceof Response) return auth;
    const body = (await readJson(request)) as { username?: unknown; password?: unknown };
    const username = typeof body.username === "string" ? body.username : "";
    const password = typeof body.password === "string" ? body.password : "";
    const account = await createAccount(username, password);
    return json({ account }, 201);
  });
}
