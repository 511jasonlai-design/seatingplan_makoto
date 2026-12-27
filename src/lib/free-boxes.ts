import type { WorkArea } from "./types";

export const FREE_BOX_LIMIT = 12;
export const OFFSITE_PEOPLE_LIMIT = 6;

export function isFreeBox(area: Pick<WorkArea, "id" | "free">): boolean {
  return area.free === true || area.id.startsWith("free-");
}

export function freeBoxesOf(areas: WorkArea[]): WorkArea[] {
  return areas.filter(isFreeBox);
}

export function placedFreeBoxes(areas: WorkArea[]): WorkArea[] {
  return freeBoxesOf(areas).filter((area) => area.x != null && area.y != null);
}

export function unplacedFreeBoxes(areas: WorkArea[]): WorkArea[] {
  return freeBoxesOf(areas).filter((area) => area.x == null || area.y == null);
}

export function clampPercent(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(100, Math.max(0, Math.round(n * 10) / 10));
}

export function emptyFreeBox(id: string, workName = "作業"): WorkArea {
  return {
    id,
    name: workName,
    workType: "",
    tanto: "",
    people: [],
    staff: [],
    free: true,
    x: null,
    y: null,
  };
}
