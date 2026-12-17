import { timingSafeEqual } from "node:crypto";

// The published app reads ZASEKI_SETUP_TOKEN from its secret store.
// When that value is missing, the first admin cannot be created.
export function setupTokenMatches(given: string): boolean {
  const expected = process.env.ZASEKI_SETUP_TOKEN?.trim() ?? "";
  if (!expected || !given) return false;
  const provided = Buffer.from(given);
  const stored = Buffer.from(expected);
  if (provided.length !== stored.length) {
    timingSafeEqual(stored, stored);
    return false;
  }
  return timingSafeEqual(provided, stored);
}