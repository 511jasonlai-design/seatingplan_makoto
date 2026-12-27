import type { LocationId } from "./locations";

export const CLEANING_SLOT_LABEL = "15:00-15:30";

export function isCleaningSlotLabel(label: string): boolean {
  return /^15:00\s*[-–—〜～~]\s*15:30$/.test(label.trim());
}

export function showCleaningFrame(locationId: LocationId | string, slotLabel: string): boolean {
  return locationId === "matsumae" && isCleaningSlotLabel(slotLabel);
}

export function showRegularChartBoxes(locationId: LocationId | string, slotLabel: string): boolean {
  return !showCleaningFrame(locationId, slotLabel);
}
