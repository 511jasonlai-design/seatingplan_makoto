export type SheetPayload = {
  users: { number: number; name: string }[];
  staff: string[];
  replaceStaff: boolean;
  schedule: Record<string, Record<string, number[]>>;
};

export type SheetSlotPreview = {
  weekday: number;
  weekdayLabel: string;
  slotId: string;
  label: string;
  count: number;
  unmatched: number;
};

export type SheetPreview = {
  users: number;
  staff: number;
  slots: SheetSlotPreview[];
  warnings: string[];
};
