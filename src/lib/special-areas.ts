import type { AreaTemplate, Settings, SlotState, TimedPerson, WorkArea } from "./types";

export const SPECIAL_AREAS: AreaTemplate[] = [
  { id: "area-monitoring", name: "外部の人とのモニタリング" },
  { id: "area-meeting", name: "内部の個別支援計画作成会議" },
];

export const MONITORING_AREA_ID = "area-monitoring";
export const MEETING_AREA_ID = "area-meeting";
export const CLEANING_AREA_ID = "area-cleaning";
export const CLEANING_AREA: AreaTemplate = { id: CLEANING_AREA_ID, name: "施設内掃除" };

const SPECIAL_IDS = new Set(SPECIAL_AREAS.map((area) => area.id));
const SPECIAL_BY_ID = new Map(SPECIAL_AREAS.map((area) => [area.id, area]));
const SPECIAL_BY_NAME = new Map(SPECIAL_AREAS.map((area) => [area.name, area]));

export function isSpecialAreaId(id: string): boolean {
  return SPECIAL_IDS.has(id);
}

export function isCleaningAreaId(id: string): boolean {
  return id === CLEANING_AREA_ID;
}

export function isFixedAreaId(id: string): boolean {
  return isSpecialAreaId(id) || isCleaningAreaId(id);
}

export function isMonitoringAreaId(id: string): boolean {
  return id === MONITORING_AREA_ID;
}

export function isMonitoringPlace(place: string): boolean {
  return place === `area-people:${MONITORING_AREA_ID}` || place === `area-staff:${MONITORING_AREA_ID}`;
}

export function specialAreaName(id: string): string {
  if (id === CLEANING_AREA_ID) return CLEANING_AREA.name;
  return SPECIAL_BY_ID.get(id)?.name ?? "";
}

function uniquePeople(list: TimedPerson[]): TimedPerson[] {
  const seen = new Set<string>();
  const people: TimedPerson[] = [];
  for (const person of list) {
    if (seen.has(person.id)) continue;
    seen.add(person.id);
    people.push(person);
  }
  return people;
}

function emptySpecial(id: string): WorkArea {
  return {
    id,
    name: specialAreaName(id),
    workType: "",
    tanto: "",
    people: [],
    staff: [],
  };
}

function mergeArea(base: WorkArea, extra: WorkArea): WorkArea {
  const tanto = [base.tanto.trim(), extra.tanto.trim()].filter(Boolean).join(" ");
  return {
    ...base,
    tanto: tanto.slice(0, 200),
    people: uniquePeople([...base.people, ...extra.people]),
    staff: uniquePeople([...base.staff, ...extra.staff]),
    workType: base.workType || extra.workType || "",
  };
}

function matchSpecial(area: Pick<WorkArea, "id" | "name">): AreaTemplate | undefined {
  return SPECIAL_BY_ID.get(area.id) ?? SPECIAL_BY_NAME.get(area.name.trim());
}

function emptyCleaning(): WorkArea {
  return {
    id: CLEANING_AREA_ID,
    name: CLEANING_AREA.name,
    workType: "",
    tanto: "",
    people: [],
    staff: [],
  };
}

export function ensureSpecialAreas(areas: WorkArea[] | null | undefined): WorkArea[] {
  const regular: WorkArea[] = [];
  const found = new Map<string, WorkArea>();
  let cleaning: WorkArea | null = null;
  for (const area of areas ?? []) {
    if (area.id === CLEANING_AREA_ID || area.name.trim() === CLEANING_AREA.name) {
      const normalized: WorkArea = {
        ...area,
        id: CLEANING_AREA_ID,
        name: CLEANING_AREA.name,
        workType: area.workType ?? "",
        tanto: area.tanto ?? "",
        people: Array.isArray(area.people) ? area.people : [],
        staff: Array.isArray(area.staff) ? area.staff : [],
      };
      cleaning = cleaning ? mergeArea(cleaning, normalized) : normalized;
      continue;
    }
    const special = matchSpecial(area);
    if (!special) {
      regular.push(area);
      continue;
    }
    const normalized: WorkArea = {
      ...area,
      id: special.id,
      name: special.name,
      workType: area.workType ?? "",
      tanto: area.tanto ?? "",
      people: Array.isArray(area.people) ? area.people : [],
      staff: Array.isArray(area.staff) ? area.staff : [],
    };
    const previous = found.get(special.id);
    found.set(special.id, previous ? mergeArea(previous, normalized) : normalized);
  }
  return [...regular, ...SPECIAL_AREAS.map((item) => found.get(item.id) ?? emptySpecial(item.id)), cleaning ?? emptyCleaning()];
}

export function ensureSettingsAreas(areas: AreaTemplate[] | null | undefined): AreaTemplate[] {
  const regular: AreaTemplate[] = [];
  for (const area of areas ?? []) {
    const special = SPECIAL_BY_ID.get(area.id) ?? SPECIAL_BY_NAME.get(area.name.trim());
    if (special || area.id === CLEANING_AREA_ID || area.name.trim() === CLEANING_AREA.name) continue;
    regular.push(area);
  }
  return [...regular, ...SPECIAL_AREAS.map((area) => ({ ...area }))];
}

export function ensureSlotSpecialAreas(slot: SlotState): SlotState {
  return { ...slot, areas: ensureSpecialAreas(slot.areas) };
}

export function ensureSettingsSpecialAreas(settings: Settings): Settings {
  return { ...settings, areas: ensureSettingsAreas(settings.areas) };
}

export function regularAreas(areas: WorkArea[]): WorkArea[] {
  return areas.filter((area) => !isFixedAreaId(area.id) && area.free !== true && !area.id.startsWith("free-"));
}

export function cleaningAreaOf(areas: WorkArea[]): WorkArea {
  return areas.find((area) => isCleaningAreaId(area.id)) ?? emptyCleaning();
}

export function specialAreasOf(areas: WorkArea[]): WorkArea[] {
  const byId = new Map(areas.map((area) => [area.id, area]));
  return SPECIAL_AREAS.map((item) => byId.get(item.id) ?? emptySpecial(item.id));
}

// Print shows a default whole-slot time even when the box is unused.
// That clock is not stored data. Real data is people, staff, 外部の人/担当 text,
// or a monitoring window the editor actually saved.
export function specialAreaHasPrintData(area: WorkArea): boolean {
  if (area.people.length > 0 || area.staff.length > 0) return true;
  if (area.tanto.trim()) return true;
  if (area.timeStart != null || area.timeEnd != null) return true;
  return false;
}

export function specialAreasForPrint(areas: WorkArea[]): WorkArea[] {
  return specialAreasOf(areas).filter(specialAreaHasPrintData);
}
