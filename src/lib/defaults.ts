import { SPECIAL_AREAS } from "./special-areas";
import type { AreaTemplate, NoteTemplate, Settings, SlotConfig, TableConfig, WorkTemplate } from "./types";

export const defaultSlots: SlotConfig[] = [
  { id: "t0900", label: "09:00-10:00" },
  { id: "t1000", label: "10:00-11:00" },
  { id: "t1100", label: "11:00-12:00" },
  { id: "t1300", label: "13:00-14:00" },
  { id: "t1400", label: "14:00-15:00" },
  { id: "t1530", label: "15:00-15:30" },
];

export const defaultTables: TableConfig[] = [
  { id: "A", label: "A卓", cols: 2, seats: [1, 6, 2, 5, 3, 4], zone: "left" },
  { id: "B", label: "B卓", cols: 2, seats: [7, 8, 13, 14], zone: "top" },
  { id: "C", label: "C卓", cols: 2, seats: [9, 10, 15, 16], zone: "top" },
  { id: "D", label: "D卓", cols: 2, seats: [11, 12, 17, 18], zone: "top" },
  { id: "E", label: "E卓", cols: 2, seats: [19, 20], zone: "bottom" },
  { id: "F", label: "F卓", cols: 2, seats: [21, 22], zone: "bottom" },
  { id: "G", label: "G卓", cols: 2, seats: [23, 24], zone: "bottom" },
  { id: "H", label: "H卓", cols: 2, seats: [25, 30, 26, 29, 27, 28], zone: "extra" },
  { id: "J", label: "J卓", cols: 1, seats: [31], zone: "extra" },
];

export const defaultAreas: AreaTemplate[] = [
  { id: "area-tsurusaki", name: "つるさき食品（就労）" },
  { id: "area-momo-work", name: "MOMO（就労）" },
  { id: "area-momo-support", name: "MOMO（支援）" },
  { id: "area-sunray-work", name: "SUNRAY（就労）" },
  { id: "area-sunray-support", name: "SUNRAY（支援）" },
  { id: "area-a-farm-work", name: "A農園（就労）" },
  { id: "area-a-farm-support", name: "A農園（支援）" },
  { id: "area-b-farm-work", name: "B農園（就労）" },
  { id: "area-b-farm-support", name: "B農園（支援）" },
  { id: "area-office", name: "事務作業" },
  ...SPECIAL_AREAS,
];

export const defaultWorks: WorkTemplate[] = [
  { id: "work-pack", name: "箱詰め" },
  { id: "work-inspect", name: "検品" },
  { id: "work-enclose", name: "封入" },
  { id: "work-assemble", name: "部品組立" },
];

export const defaultNotes: NoteTemplate[] = [
  { id: "note-support", label: "支援担当" },
  { id: "note-transport", label: "送迎" },
  { id: "note-office", label: "事務" },
  { id: "note-break", label: "休憩" },
  { id: "note-key", label: "鍵当番" },
];

export function defaultSettings(): Settings {
  return {
    facilityName: "座席配置",
    slots: defaultSlots.map((s) => ({ ...s })),
    tables: defaultTables.map((t) => ({ ...t, seats: [...t.seats] })),
    areas: defaultAreas.map((a) => ({ ...a })),
    works: defaultWorks.map((w) => ({ ...w })),
    notes: defaultNotes.map((n) => ({ ...n })),
    demo: true,
  };
}
