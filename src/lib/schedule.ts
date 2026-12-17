import { asRecord } from "./json";
import type { ScheduleData } from "./types";

const WEEKDAYS = ["1", "2", "3", "4", "5"];

export function emptySchedule(): ScheduleData {
  return { days: { "1": {}, "2": {}, "3": {}, "4": {}, "5": {} } };
}

export function normalizeSchedule(input: unknown, slotIds: string[], allowedIds: Set<string>): ScheduleData {
  const days: ScheduleData["days"] = { "1": {}, "2": {}, "3": {}, "4": {}, "5": {} };
  const record = asRecord(input);
  const source = asRecord(record.days ?? record);
  for (const key of WEEKDAYS) {
    const day = asRecord(source[key]);
    for (const slotId of slotIds) {
      const raw = day[slotId];
      const ids: string[] = [];
      if (Array.isArray(raw)) {
        for (const item of raw) {
          if (typeof item !== "string" || !allowedIds.has(item) || ids.includes(item)) continue;
          ids.push(item);
          if (ids.length >= 300) break;
        }
      }
      days[key][slotId] = ids;
    }
  }
  return { days };
}
