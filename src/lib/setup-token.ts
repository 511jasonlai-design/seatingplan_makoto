import { createHash, timingSafeEqual } from "node:crypto";

const TOKEN_ENV = "ZASEKI_SETUP_TOKEN";

// Copying from the secrets card can add a newline, a BOM, or a different
// Unicode form. Both sides are reduced to the same string before compare.
export function canonSetupCode(value: string): string {
  return value
    .normalize("NFC")
    .replace(/[\u200B\u200C\u200D\uFEFF]/g, "")
    .replace(/^[\s\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+|[\s\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+$/g, "");
}

function readSetupToken(): string {
  // Bracket access stays a runtime read. A static process.env.NAME lookup
  // can be frozen to an empty value when the secret is injected after build.
  const raw = process.env[TOKEN_ENV];
  return typeof raw === "string" ? canonSetupCode(raw) : "";
}

export function setupTokenMatches(given: string): boolean {
  const expected = readSetupToken();
  const provided = canonSetupCode(given);
  if (!expected || !provided) return false;
  const left = createHash("sha256").update(expected).digest();
  const right = createHash("sha256").update(provided).digest();
  return timingSafeEqual(left, right);
}
