import type { PersonRef, SideNote, SlotState } from "./types";

export function displayNoteLabel(label: string): string {
  return label === "送迎" ? "送迎メモ" : label;
}

export function appendNoteName(value: string, name: string): string {
  const current = value.trim();
  const next = name.trim();
  if (!next) return value;
  if (!current) return next;
  const parts = current.split(/[、,]/).map((part) => part.trim());
  if (parts.includes(next) || current.includes(next)) return value;
  return `${current}、${next}`;
}

export function noteStaff(note: SideNote): PersonRef[] {
  return Array.isArray(note.staff) ? note.staff : [];
}

export function noteHasContent(note: SideNote): boolean {
  return noteStaff(note).length > 0 || note.value.trim().length > 0;
}

export function noteDisplayText(note: SideNote): string {
  const names = noteStaff(note)
    .map((person) => person.name.trim())
    .filter(Boolean);
  const leftover = note.value.trim();
  if (names.length && leftover) return `${names.join("、")}、${leftover}`;
  if (names.length) return names.join("、");
  return leftover;
}

function asStaff(person: PersonRef): PersonRef {
  return { id: person.id, name: person.name, number: person.number, kind: "staff" };
}

export function readNoteStaff(value: unknown): PersonRef[] {
  if (!Array.isArray(value)) return [];
  const people: PersonRef[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || typeof row.name !== "string" || row.kind !== "staff") continue;
    if (people.some((person) => person.id === row.id)) continue;
    people.push({
      id: row.id,
      name: row.name,
      number: typeof row.number === "number" ? row.number : null,
      kind: "staff",
    });
  }
  return people;
}

function uniqueStaffByName(staff: PersonRef[]): Map<string, PersonRef> {
  const counts = new Map<string, PersonRef[]>();
  for (const person of staff) {
    if (person.kind !== "staff") continue;
    const name = person.name.trim();
    if (!name) continue;
    const list = counts.get(name) ?? [];
    list.push(person);
    counts.set(name, list);
  }
  const unique = new Map<string, PersonRef>();
  for (const [name, list] of counts) {
    if (list.length === 1) unique.set(name, list[0]);
  }
  return unique;
}

export function migrateNote(note: SideNote, staff: PersonRef[]): SideNote {
  const selected = Array.isArray(note.staff) ? readNoteStaff(note.staff) : [];
  const raw = typeof note.value === "string" ? note.value.trim() : "";
  if (!raw) return { id: note.id, label: note.label, value: "", staff: selected };
  const byName = uniqueStaffByName(staff);
  const whole = byName.get(raw);
  if (whole && !selected.some((person) => person.id === whole.id)) {
    return { id: note.id, label: note.label, value: "", staff: [...selected, asStaff(whole)] };
  }
  if (whole) return { id: note.id, label: note.label, value: "", staff: selected };
  const parts = raw.split(/[、,]/).map((part) => part.trim()).filter(Boolean);
  if (parts.length <= 1) return { id: note.id, label: note.label, value: raw, staff: selected };
  const next = [...selected];
  const kept: string[] = [];
  for (const part of parts) {
    const match = byName.get(part);
    if (match && !next.some((person) => person.id === match.id)) next.push(asStaff(match));
    else if (!match) kept.push(part);
  }
  return { id: note.id, label: note.label, value: kept.join("、"), staff: next };
}

export function migrateNotes(notes: SideNote[], staff: PersonRef[]): SideNote[] {
  return notes.map((note) => migrateNote(note, staff));
}

export function hydrateSlotNotes(slot: SlotState, staff: PersonRef[]): SlotState {
  return { ...slot, notes: migrateNotes(slot.notes ?? [], staff) };
}

export function hydrateSlotsNotes(slots: Record<string, SlotState>, staff: PersonRef[]): Record<string, SlotState> {
  const next: Record<string, SlotState> = {};
  for (const [id, slot] of Object.entries(slots)) next[id] = hydrateSlotNotes(slot, staff);
  return next;
}
