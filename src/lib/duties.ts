import type { DutyRole, PersonRef, SlotDuties, SlotState } from "./types";

export const DUTY_ROLES: { id: DutyRole; label: string }[] = [
  { id: "reception", label: "受入" },
  { id: "support", label: "サポート" },
  { id: "transport", label: "送迎" },
];

export function emptyDuties(): SlotDuties {
  return { reception: [], support: [], transport: [] };
}

function staffOnly(list: unknown): PersonRef[] {
  if (!Array.isArray(list)) return [];
  const people: PersonRef[] = [];
  for (const item of list) {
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

export function readDuties(value: unknown): SlotDuties {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    reception: staffOnly(row.reception),
    support: staffOnly(row.support),
    transport: staffOnly(row.transport),
  };
}

export function dutyRoleOf(slot: SlotState, id: string): DutyRole | null {
  const duties = slot.duties ?? emptyDuties();
  for (const role of DUTY_ROLES) {
    if (duties[role.id].some((person) => person.id === id)) return role.id;
  }
  return null;
}

export function dutyLabel(role: DutyRole): string {
  return DUTY_ROLES.find((item) => item.id === role)?.label ?? role;
}

export function staffHasOtherWork(slot: SlotState, id: string): boolean {
  if (Object.values(slot.seats).some((people) => people.some((person) => person.id === id))) return true;
  for (const area of slot.areas) {
    if (area.people.some((person) => person.id === id) || area.staff.some((person) => person.id === id)) return true;
    if (area.tanto.includes(slot.staffOnDuty.find((person) => person.id === id)?.name ?? "\u0000")) return true;
  }
  if (slot.consultation.some((person) => person.id === id)) return true;
  return false;
}

export function dutyConflict(slot: SlotState): string {
  const duties = slot.duties ?? emptyDuties();
  const seen = new Map<string, DutyRole>();
  for (const role of DUTY_ROLES) {
    for (const person of duties[role.id]) {
      if (person.kind !== "staff") return `${dutyLabel(role.id)}には職員だけを選べます。`;
      const previous = seen.get(person.id);
      if (previous) return `${person.name}さんは${dutyLabel(previous)}と${dutyLabel(role.id)}の両方には入れません。`;
      seen.set(person.id, role.id);
      if (staffHasOtherWork(slot, person.id)) {
        return `${person.name}さんは${dutyLabel(role.id)}に入っているため、ほかの作業には入れません。`;
      }
    }
  }
  return "";
}

export function dutyBlockMessage(slot: SlotState, person: PersonRef): string {
  const role = dutyRoleOf(slot, person.id);
  return role ? `${person.name}さんは${dutyLabel(role)}に入っているため、ほかの作業には入れません。` : "";
}
