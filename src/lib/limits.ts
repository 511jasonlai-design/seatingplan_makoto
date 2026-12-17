export const MAX_DAY_RECORDS = 2000;
export const MAX_PEOPLE = 2000;

const hits = new Map<string, number[]>();

export function allowBurst(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((at) => now - at < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  trimHits(now, windowMs);
  return true;
}

export function tooManyHits(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((at) => now - at < windowMs);
  hits.set(key, recent);
  trimHits(now, windowMs);
  return recent.length >= limit;
}

export function noteHit(key: string, windowMs: number): void {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((at) => now - at < windowMs);
  recent.push(now);
  hits.set(key, recent);
  trimHits(now, windowMs);
}

function trimHits(now: number, windowMs: number): void {
  if (hits.size <= 500) return;
  for (const [name, times] of hits) {
    if (times.every((at) => now - at >= windowMs)) hits.delete(name);
  }
}
