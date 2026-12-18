import { authorizeBoard, readJson } from "@/lib/guard";
import { fail, json, run } from "@/lib/http";
import { createPerson, listPeople } from "@/lib/store";
import { ValidationError, cleanName } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return run(async () => {
    const auth = await authorizeBoard(request);
    if (auth instanceof Response) return auth;
    const people = await listPeople(auth.space, auth.location);
    return json({ people });
  });
}

export function POST(request: Request) {
  return run(async () => {
    const auth = await authorizeBoard(request);
    if (auth instanceof Response) return auth;
    const body = (await readJson(request)) as { kind?: unknown; name?: unknown; number?: unknown };
    const kind = body.kind === "staff" ? "staff" : body.kind === "user" ? "user" : null;
    if (!kind) return fail("種別が正しくありません", 400);
    const number = parseNumber(body.number);
    const created = await createPerson(auth.space, auth.location, { kind, name: cleanName(body.name), number });
    return json(created, 201);
  });
}

function parseNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 9999) {
    throw new ValidationError("番号は1から9999までです");
  }
  return n;
}
