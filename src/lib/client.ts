let apiLocation = "matsumae";

export function setApiLocation(id: string) {
  apiLocation = id;
}

function withLocation(url: string): string {
  const parsed = new URL(url, "http://local");
  if (!parsed.searchParams.has("location")) parsed.searchParams.set("location", apiLocation);
  return `${parsed.pathname}${parsed.search}`;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const isForm = typeof FormData !== "undefined" && init?.body instanceof FormData;
  if (init?.body && !isForm && !headers.has("content-type")) headers.set("content-type", "application/json");
  const res = await fetch(withLocation(url), {
    ...init,
    cache: "no-store",
    credentials: "same-origin",
    headers,
  });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : "通信に失敗しました";
    throw new ApiError(res.status, message);
  }
  return data as T;
}
