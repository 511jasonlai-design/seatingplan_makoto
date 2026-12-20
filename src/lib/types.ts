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

export type NoteTemplate = {
  id: string;
  label: string;
};

export type Settings = {
  facilityName: string;
  slots: SlotConfig[];
  tables: TableConfig[];
  areas: AreaTemplate[];
  notes: NoteTemplate[];
  demo: boolean;
};

export type WorkArea = {
  workType?: "就労" | "支援" | "";
  id: string;
  name: string;
  tanto: string;
  people: PersonRef[];
  staff: PersonRef[];
};

export type SideNote = {
  id: string;
  label: string;
  value: string;
};

// Half-open intervals in 15-minute units from the beginning of the slot.
export type SeatTime = { key: string; id: string; start: number; end: number };

export type SlotState = {
  timed?: SeatTime[];
  attendance: PersonRef[];
  seats: Record<string, PersonRef | null>;
  areas: WorkArea[];
  consultation: PersonRef[];
  absent: PersonRef[];
  staffOnDuty: PersonRef[];
  notes: SideNote[];
  memo: string;
};

export type Placement =
  | { type: "pool" }
  | { type: "duty" }
  | { type: "seat"; key: string }
  | { type: "area-people"; areaId: string }
  | { type: "area-staff"; areaId: string }
  | { type: "consult" }
  | { type: "absent" }
  | { type: "tanto"; areaId: string };

export type DataSpace = "production" | "preview";

export type ScheduleData = {
  days: Record<string, Record<string, string[]>>;
};
