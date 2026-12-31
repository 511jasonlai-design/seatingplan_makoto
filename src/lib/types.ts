import type { StaffWeekDuty } from "./staff-duty";

export type PersonKind = "user" | "staff" | "guest";

export type PersonRef = {
  id: string;
  name: string;
  number: number | null;
  kind: PersonKind;
};

export type PersonRow = {
  id: string;
  kind: "user" | "staff";
  number: number | null;
  name: string;
  active: boolean;
  sample: boolean;
  sortOrder: number;
  // Weekday duty for staff. Missing means no duty times are recorded.
  duty?: StaffWeekDuty;
};

export type SlotConfig = {
  id: string;
  label: string;
};

export type TableZone = "left" | "top" | "bottom" | "extra";

export type TableConfig = {
  id: string;
  label: string;
  cols: number;
  seats: number[];
  zone: TableZone;
};

export type AreaTemplate = {
  id: string;
  name: string;
};

export type WorkTemplate = {
  id: string;
  name: string;
};

export type NoteTemplate = {
  id: string;
  label: string;
};

export type Settings = {
  facilityName: string;
  managerStaffId?: string;
  slots: SlotConfig[];
  tables: TableConfig[];
  areas: AreaTemplate[];
  works: WorkTemplate[];
  notes: NoteTemplate[];
  demo: boolean;
};

export type TimedPerson = PersonRef & {
  start: number;
  end: number;
};

export type WorkArea = {
  workType?: "就労" | "支援" | "";
  id: string;
  name: string;
  tanto: string;
  people: TimedPerson[];
  staff: TimedPerson[];
  // Free-placement box: work name + user, dropped onto blank floor space.
  free?: boolean;
  x?: number | null;
  y?: number | null;
  // Optional activity window in quarter-hour units. Used by monitoring.
  timeStart?: number | null;
  timeEnd?: number | null;
};

export type SideNote = {
  id: string;
  label: string;
  // Leftover free text that is not a staff selection. Kept for old records.
  value: string;
  // Staff chosen for this memo row. Missing on records saved before the dropdown.
  staff?: PersonRef[];
};

// Half-open intervals in 15-minute units from the beginning of the slot.
export type SeatTime = { key: string; id: string; start: number; end: number };

export type DutyRole = "reception" | "support" | "transport";

export type SlotDuties = {
  reception: PersonRef[];
  support: PersonRef[];
  transport: PersonRef[];
};

export type SlotState = {
  timed?: SeatTime[];
  attendance: PersonRef[];
  seats: Record<string, TimedPerson[]>;
  // Seat-number work ids. Empty or missing means 未設定. Tied to the seat, not the person.
  seatWorks?: Record<string, string>;
  // Legacy table-level work, carried onto seats when seatWorks is absent.
  tableWorks?: Record<string, string>;
  areas: WorkArea[];
  staffOnDuty: PersonRef[];
  duties: SlotDuties;
  notes: SideNote[];
  memo: string;
  quarterCount: number;
};

export type PlaceTarget =
  | { type: "seat"; key: string }
  | { type: "area-people"; areaId: string }
  | { type: "area-staff"; areaId: string };

export type DragInfo =
  | { kind: "list" }
  | { kind: "placed"; place: PlaceTarget; start: number; end: number };

export type DragPerson = PersonRef & { drag?: DragInfo };

export type SpanEdit = {
  person: PersonRef;
  origin: { place: PlaceTarget; start: number };
  start: number;
  end: number;
  target: PlaceTarget | null;
  split: number;
};

export type Placement =
  | { type: "pool" }
  | { type: "duty" }
  | { type: "seat"; key: string }
  | { type: "area-people"; areaId: string }
  | { type: "area-staff"; areaId: string }
  | { type: "tanto"; areaId: string };

export type DataSpace = "production" | "preview";

export type ScheduleData = {
  days: Record<string, Record<string, string[]>>;
};
