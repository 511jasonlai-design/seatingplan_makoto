import { noteHasContent, noteStaff } from "./note-text";
import type { PersonRow, Settings, SideNote, SlotState } from "./types";

export const DAILY_ROLES = [
  { id: "support", label: "支援担当" },
  { id: "key", label: "鍵当番" },
] as const;

type Assignee = { id: string; name: string };
export type DailyDuties = Record<(typeof DAILY_ROLES)[number]["id"], Assignee>;

// The empty ID already represents the unnamed manager in saved days.
export const UNASSIGNED_KEY: Assignee = { id: "key:none", name: "" };

export function isDailyLabel(label: string) {
  return DAILY_ROLES.some((role) => role.label === label.trim());
}

export function dutyOptions(roster: PersonRow[], managerStaffId?: string): Assignee[] {
  const staff = roster.filter((p) => p.active && p.kind === "staff").map(({ id, name }) => ({ id, name }));
  const manager = staff.find((p) => p.id === managerStaffId) ?? { id: "", name: "管理者" };
  return [manager, ...staff.filter((p) => p.id !== manager.id)];
}

// The day snapshot takes precedence over later changes to the roster or manager.
export function resolveDailyDuties(
  day: { dailyDuties?: DailyDuties; slots: Record<string, unknown>; sample?: boolean; version?: number },
  settings: Settings,
  roster: PersonRow[],
): DailyDuties {
  if (day.dailyDuties) return day.dailyDuties;
  const options = dutyOptions(roster, settings.managerStaffId);
  const manager = options[0];
  const result = { support: manager, key: UNASSIGNED_KEY };
  if (day.sample && day.version === 1) return result;
  const notes = Object.values(day.slots).flatMap((slot) => (slot as SlotState)?.notes ?? []);
  for (const role of DAILY_ROLES) {
    const candidates = new Map<string, Assignee>();
    let ambiguous = false;
    for (const note of notes.filter((n) => n.label.trim() === role.label)) {
      for (const staff of noteStaff(note)) {
        const match = options.find((p) => p.id === staff.id && p.id !== "");
        if (match) candidates.set(match.id, match);
        else ambiguous = true;
      }
      const name = note.value.replace(/\s/g, "");
      if (!name) continue;
      const matches = name === "管理者" ? [manager] : options.filter((p) => p.name.replace(/\s/g, "") === name);
      if (matches.length === 1) candidates.set(matches[0].id, matches[0]);
      else ambiguous = true;
    }
    if (ambiguous || candidates.size > 1) result[role.id] = { id: "legacy:review", name: "要確認" };
    else if (candidates.size === 1) result[role.id] = [...candidates.values()][0];
  }
  return result;
}

// Preserve retired fields in the original day's JSON only, never in a copied slot.
export function retiredFields(slots: Record<string, SlotState>) {
  const archive: Record<string, { notes: SideNote[]; consultation?: unknown[]; absent?: unknown[] }> = {};
  for (const [id, slot] of Object.entries(slots)) {
    const { consultation, absent } = slot as SlotState & { consultation?: unknown[]; absent?: unknown[] };
    const notes = (slot.notes ?? []).filter((n) => isDailyLabel(n.label) && noteHasContent(n));
    if (notes.length || consultation?.length || absent?.length) archive[id] = { notes, consultation, absent };
  }
  return Object.keys(archive).length ? archive : undefined;
}
