import type { PersonRef, SlotState } from "./types";

export function splitPersonName(name: string): { surname: string; given: string } {
  const trimmed = name.trim().replace(/\s+/g, " ");
  if (!trimmed) return { surname: "", given: "" };
  const space = trimmed.indexOf(" ");
  if (space < 0) return { surname: trimmed, given: "" };
  return { surname: trimmed.slice(0, space), given: trimmed.slice(space + 1).replace(/\s+/g, "") };
}

export function shortDisplayName(name: string, contextNames: Iterable<string>): string {
  const { surname, given } = splitPersonName(name);
  if (!surname) return name.trim();
  if (!given) return surname;
  let collisions = 0;
  for (const other of contextNames) {
    if (splitPersonName(other).surname === surname) collisions += 1;
    if (collisions > 1) return `${surname} ${given[0]}`;
  }
  return surname;
}

export function uniquePeople(people: Iterable<Pick<PersonRef, "id" | "name">>): Pick<PersonRef, "id" | "name">[] {
  const seen = new Set<string>();
  const list: Pick<PersonRef, "id" | "name">[] = [];
  for (const person of people) {
    if (!person.id || seen.has(person.id)) continue;
    seen.add(person.id);
    list.push({ id: person.id, name: person.name });
  }
  return list;
}

export function slotDisplayPeople(slot: SlotState): Pick<PersonRef, "id" | "name">[] {
  const people: Pick<PersonRef, "id" | "name">[] = [...slot.attendance, ...slot.staffOnDuty];
  for (const occupants of Object.values(slot.seats)) people.push(...occupants);
  for (const area of slot.areas) {
    people.push(...area.people, ...area.staff);
  }
  const duties = slot.duties;
  if (duties) people.push(...duties.reception, ...duties.support, ...duties.transport);
  for (const note of slot.notes) {
    if (note.staff) people.push(...note.staff);
  }
  return uniquePeople(people);
}

export function shortNameMap(people: Iterable<Pick<PersonRef, "id" | "name">>): Map<string, string> {
  const list = uniquePeople(people);
  const names = list.map((person) => person.name);
  const map = new Map<string, string>();
  for (const person of list) map.set(person.id, shortDisplayName(person.name, names));
  return map;
}

export function shownName(person: Pick<PersonRef, "id" | "name">, names: Map<string, string>, contextNames?: Iterable<string>): string {
  return names.get(person.id) ?? shortDisplayName(person.name, contextNames ?? [person.name]);
}

export function areaStaffBeside(
  area: { tanto: string; staff: Pick<PersonRef, "id" | "name">[] },
  nameOf: (person: Pick<PersonRef, "id" | "name">) => string,
  contextNames: Iterable<string>,
): string {
  const shown: string[] = [];
  const surnames = new Set<string>();
  for (const person of area.staff) {
    const label = nameOf(person);
    if (!label) continue;
    shown.push(label);
    surnames.add(splitPersonName(person.name).surname);
  }
  const tanto = area.tanto.trim();
  if (tanto) {
    const surname = splitPersonName(tanto).surname;
    if (!surnames.has(surname)) shown.push(shortDisplayName(tanto, contextNames));
  }
  return shown.join(" ");
}
