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
  if (hits.size > 500) {
    for (const [name, times] of hits) {
      if (times.every((at) => now - at >= windowMs)) hits.delete(name);
    }
  }
  return true;
}
