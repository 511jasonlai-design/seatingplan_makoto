import type { PersonRef, PersonRow } from "./types";

export function personLabel(person: Pick<PersonRef, "name" | "number">): string {
  return person.number != null ? `${person.number} ${person.name}` : person.name;
}

export function sortPeople<T extends Pick<PersonRow, "number" | "name" | "sortOrder">>(people: T[]): T[] {
  return [...people].sort((a, b) => {
    const an = a.number ?? 9999;
    const bn = b.number ?? 9999;
    if (an !== bn) return an - bn;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.name.localeCompare(b.name, "ja");
  });
}

export function newId(prefix: string): string {
  const hex = globalThis.crypto.randomUUID().replace(/-/g, "");
  return `${prefix}${hex}`;
}
