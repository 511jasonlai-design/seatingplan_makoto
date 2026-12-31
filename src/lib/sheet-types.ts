import type { StaffDutyImport } from "./staff-duty";

export type SheetPayload = {
  kind?: "roster" | "staff-duty";
  users: { number: number; name: string }[];
  staff: string[];
  replaceStaff: boolean;
  schedule: Record<string, Record<string, number[]>>;
  staffDuties?: StaffDutyImport[];
};

export type SheetSlotPreview = {
  weekday: number;
  weekdayLabel: string;
  slotId: string;
  label: string;
  count: number;
  unmatched: number;
};

export type SheetDutyPreview = {
  name: string;
  recorded: number;
};

export type SheetPreview = {
  kind?: "roster" | "staff-duty";
  users: number;
  staff: number;
  slots: SheetSlotPreview[];
  staffDuties?: SheetDutyPreview[];
  warnings: string[];
};
