import { ValidationError } from "./validate";

export function json(data: unknown, status = 200, extra?: Record<string, string>): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "private, no-store", ...extra },
  });
}

export function fail(message: string, status: number): Response {
  return json({ error: message }, status);
}

export async function run(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ValidationError) return fail(error.message, 400);
    const raw = error instanceof Error ? error.message : "";
    if (!/postgres:\/\/|DATABASE_URL|password/i.test(raw)) {
      console.error("api_failed", error instanceof Error ? error.name : "error");
    } else {
      console.error("api_failed");
    }
    return fail("サーバーで問題が起きました", 500);
  }
}
