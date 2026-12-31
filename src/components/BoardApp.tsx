"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ApiError, api } from "@/lib/client";
import { addIsoDays, formatJaDate, formatJaTime, isIsoDate, todayTokyo, weekdayLabels, weekdayMon1 } from "@/lib/dates";
import { newId, personLabel } from "@/lib/people";
import { areaStaffBeside, shortNameMap, shownName, slotDisplayPeople } from "@/lib/display-name";
import { showCleaningFrame, showRegularChartBoxes } from "@/lib/cleaning";
import { emptyFreeBox, freeBoxesOf, FREE_BOX_LIMIT, unplacedFreeBoxes } from "@/lib/free-boxes";
import { isFullSpan, slotTimes, spanLabel } from "@/lib/quarter";
import { DAILY_ROLES, UNASSIGNED_KEY, dutyOptions, isDailyLabel, resolveDailyDuties, type DailyDuties } from "@/lib/daily-duties";
import { DUTY_ROLES, dutyLabel, dutyRoleOf, emptyDuties } from "@/lib/duties";
import { assignSeatWorks, workIdFromChoice, type SeatWorkMap } from "@/lib/seat-work";
import { displayNoteLabel, hydrateSlotsNotes, noteStaff } from "@/lib/note-text";
import { cleaningAreaOf, isSpecialAreaId, regularAreas, specialAreasOf } from "@/lib/special-areas";
import {
  addTemporaryToSlots,
  applyTemporaryToSlots,
  removeTemporaryFromSlots,
  isTemporaryAttendee,
  scheduledUserIds,
  temporaryCandidates,
  temporaryPeople,
} from "@/lib/temporary";
import {
  applySpanEdit,
  areaLabel,
  assignDuty,
  assignPerson,
  attendanceWork,
  clone,
  dailyWorkers,
  locationLabel,
  movePerson,
  parseDropId,
  parsePlaceId,
  partialAttendance,
  placeCaption,
  placedAttendance,
  previewSpan,
  remapQuarter,
  removeDuty,
  removePersonEntirely,
  removeSpanAt,
  setAttendance,
  setStaffOnDuty,
  slotHasPlacements,
  slotsForDay,
  unplacedAttendance,
  WORKER_LIMIT,
  workAssignments,
  workConflict,
  printError,
} from "@/lib/slot-ops";
import type {
  DragPerson,
  DutyRole,
  PersonRef,
  PersonRow,
  PlaceTarget,
  ScheduleData,
  Settings,
  SlotState,
  SpanEdit,
  TimedPerson,
  WorkArea,
} from "@/lib/types";
import { useLocation } from "./LocationProvider";
import { ConfirmDialog } from "./ConfirmDialog";
import { FloorPlan } from "./FloorPlan";
import { PeoplePicker } from "./PeoplePicker";
import { SeatWorkPanel } from "./SeatWorkPanel";
import { SpanEditor } from "./SpanEditor";
import { usePointerAssign } from "./usePointerAssign";

type DayResponse = {
  date: string;
  version: number;
  sample: boolean;
  slots: Record<string, unknown>;
  temporary?: string[];
  dailyDuties?: DailyDuties;
  extraSeatNotice?: string;
  updatedAt: string | null;
};

type ConfirmState = { title: string; body: string; ok: string; danger?: boolean; run: () => void };

export function BoardApp() {
  const router = useRouter();
  const params = useSearchParams();
  const dateParam = params.get("date") ?? "";
  const date = isIsoDate(dateParam) ? dateParam : todayTokyo();
  const { id: locationId, name: locationName, ready } = useLocation();

  const [settings, setSettings] = useState<Settings | null>(null);
  const [roster, setRoster] = useState<PersonRow[]>([]);
  const [slots, setSlots] = useState<Record<string, SlotState>>({});
  const [version, setVersion] = useState(0);
  const [sampleDay, setSampleDay] = useState(false);
  const [slotId, setSlotId] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [savedAt, setSavedAt] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState("");
  const [picker, setPicker] = useState<null | "users" | "staff" | "temporary">(null);
  const [daily, setDaily] = useState<DailyDuties | null>(null);
  const dailyRef = useRef<DailyDuties | null>(null);
  function updateDaily(next: DailyDuties) {
    dailyRef.current = next;
    setDaily(next);
  }
  const [temporaryIds, setTemporaryIds] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [guestName, setGuestName] = useState("");
  const [staffName, setStaffName] = useState("");
  const [tick, setTick] = useState(0);
  const [undoCount, setUndoCount] = useState(0);
  const [schedule, setSchedule] = useState<ScheduleData>({ days: { "1": {}, "2": {}, "3": {}, "4": {}, "5": {} } });
  const [edit, setEdit] = useState<SpanEdit | null>(null);
  const [selectedSeats, setSelectedSeats] = useState<number[]>([]);
  const [workChoice, setWorkChoice] = useState("");
  const [seatPickerOpen, setSeatPickerOpen] = useState(false);
  const [seatAssignMode, setSeatAssignMode] = useState(false);
  const [workDisplay, setWorkDisplay] = useState<"bands" | "compact">("bands");
  const [workUndoCount, setWorkUndoCount] = useState(0);

  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const versionRef = useRef(version);
  versionRef.current = version;
  const dateRef = useRef(date);
  dateRef.current = date;
  const locationRef = useRef(locationId);
  locationRef.current = locationId;
  const editLocation = useRef(locationId);
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;
  const rosterRef = useRef(roster);
  rosterRef.current = roster;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const slotIdRef = useRef(slotId);
  slotIdRef.current = slotId;
  const dirtyRef = useRef(false);
  const conflictRef = useRef(false);
  conflictRef.current = conflict;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushing = useRef(false);
  const undoRef = useRef<{ slots: Record<string, SlotState>; temporary: string[]; daily: DailyDuties }[]>([]);
  const workUndoRef = useRef<{ slotId: string; seatWorks: SeatWorkMap }[]>([]);
  const temporaryRef = useRef(temporaryIds);
  temporaryRef.current = temporaryIds;

  const slot = slotId ? slots[slotId] : undefined;

  function openPlaced(person: DragPerson, dropId: string | null) {
    if (person.drag?.kind !== "placed") return;
    const origin = person.drag;
    const parsed = dropId ? parsePlaceId(dropId) : null;
    const same =
      !parsed ||
      (parsed.type === origin.place.type &&
        (parsed.type === "seat" && origin.place.type === "seat"
          ? parsed.key === origin.place.key
          : ((parsed.type === "area-people" || parsed.type === "area-staff") &&
              "areaId" in origin.place &&
              parsed.areaId === origin.place.areaId)));
    setEdit({
      person: { id: person.id, name: person.name, number: person.number, kind: person.kind },
      origin: { place: origin.place, start: origin.start },
      start: origin.start,
      end: origin.end,
      target: same ? null : parsed,
      split: origin.start,
    });
  }

  const { bind, selected, ghost, overId } = usePointerAssign(
    (person, dropId) => {
      if (conflictRef.current) return;
      const id = slotIdRef.current;
      const currentSettings = settingsRef.current;
      if (!id || !currentSettings) return;
      const to = parseDropId(dropId);
      const current = slotsRef.current[id];
      if (!to || !current) return;
      if (person.drag?.kind === "placed") {
        if (to.type === "pool" || to.type === "duty") {
          replaceSlot(removeSpanAt(current, person.id, person.drag.place, person.drag.start), true);
          return;
        }
        if (to.type === "tanto") {
          const next = movePerson(current, person, to);
          if (next !== current) replaceSlot(next, true);
          return;
        }
        const monitoringDrop =
          (to.type === "area-people" || to.type === "area-staff") &&
          to.areaId === "area-monitoring" &&
          !(
            (person.drag.place.type === "area-people" || person.drag.place.type === "area-staff") &&
            person.drag.place.areaId === "area-monitoring"
          );
        if (monitoringDrop) {
          const result = assignPerson(current, person, to, currentSettings.tables);
          if (result.error) {
            setNotice(result.error);
            return;
          }
          if (result.slot !== current) replaceSlot(result.slot, true);
          return;
        }
        openPlaced(person, dropId);
        return;
      }
      const result = assignPerson(current, person, to, currentSettings.tables);
      if (result.error) {
        setNotice(result.error);
        return;
      }
      if (result.slot !== current) replaceSlot(result.slot, true);
    },
    (person) => openPlaced(person, null),
  );

  function composeDay(stored: unknown, day: string, currentSettings: Settings, extraIds = temporaryRef.current) {
    const people = rosterRef.current
      .filter((person) => person.active && person.kind === "user")
      .map((person) => ({ id: person.id, name: person.name, number: person.number, kind: person.kind }));
    const weekday = weekdayMon1(day);
    const slots = slotsForDay(stored, currentSettings, scheduleRef.current, people, weekday);
    const staffPeople = rosterRef.current
      .filter((person) => person.kind === "staff")
      .map((person) => ({ id: person.id, name: person.name, number: person.number, kind: person.kind }));
    const extras = temporaryPeople(extraIds, people, scheduledUserIds(scheduleRef.current, weekday));
    return applyTemporaryToSlots(hydrateSlotsNotes(slots, staffPeople), extras);
  }

  useEffect(() => {
    if (!ready) return;
    let cancel = false;
    setStatus("loading");
    setConflict(false);
    dirtyRef.current = false;
    void (async () => {
      try {
        const [settingsRes, rosterRes, dayRes, scheduleRes] = await Promise.all([
          api<{ settings: Settings; version: number }>("/api/settings"),
          api<{ people: PersonRow[] }>("/api/roster"),
          api<DayResponse>(`/api/days/${date}`),
          api<{ schedule: ScheduleData }>("/api/schedule"),
        ]);
        if (cancel) return;
        rosterRef.current = rosterRes.people;
        scheduleRef.current = scheduleRes.schedule;
        const nextTemporary = dayRes.temporary ?? [];
        temporaryRef.current = nextTemporary;
        const nextSlots = composeDay(dayRes.slots, date, settingsRes.settings, nextTemporary);
        updateDaily(resolveDailyDuties(dayRes, settingsRes.settings, rosterRes.people));
        setSettings(settingsRes.settings);
        settingsRef.current = settingsRes.settings;
        setRoster(rosterRes.people);
        setSchedule(scheduleRes.schedule);
        setSlots(nextSlots);
        slotsRef.current = nextSlots;
        setTemporaryIds(nextTemporary);
        setVersion(dayRes.version);
        versionRef.current = dayRes.version;
        setSampleDay(dayRes.sample);
        if (dayRes.extraSeatNotice) setNotice(dayRes.extraSeatNotice);
        setSlotId((prev) => {
          if (prev && settingsRes.settings.slots.some((item) => item.id === prev)) return prev;
          const wanted = new URLSearchParams(window.location.search).get("slot");
          if (wanted && settingsRes.settings.slots.some((item) => item.id === wanted)) return wanted;
          return settingsRes.settings.slots[0]?.id ?? null;
        });
        undoRef.current = [];
        setUndoCount(0);
        workUndoRef.current = [];
        setWorkUndoCount(0);
        setSelectedSeats([]);
        setSaveState("idle");
        setStatus("ready");
      } catch (error) {
        if (cancel) return;
        setLoadError(error instanceof ApiError ? error.message : "読み込めませんでした");
        setStatus("error");
      }
    })();
    return () => {
      cancel = true;
    };
  }, [date, tick, locationId, ready]);

  useEffect(() => {
    try {
      const stored = localStorage.getItem("seatWorkDisplay");
      if (stored === "compact" || stored === "bands") setWorkDisplay(stored);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (status !== "ready") return;
    const timer = setInterval(() => {
      if (dirtyRef.current || conflictRef.current || document.hidden) return;
      const active = document.activeElement;
      if (active && ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)) return;
      const currentSettings = settingsRef.current;
      if (!currentSettings) return;
      void api<DayResponse>(`/api/days/${dateRef.current}`)
        .then((day) => {
          if (day.date !== dateRef.current || locationId !== locationRef.current || currentSettings !== settingsRef.current) return;
          if (dirtyRef.current || conflictRef.current || day.version <= versionRef.current) return;
          updateDaily(resolveDailyDuties(day, currentSettings, rosterRef.current));
          undoRef.current = [];
          setUndoCount(0);
          workUndoRef.current = [];
          setWorkUndoCount(0);
          const nextTemporary = day.temporary ?? [];
          temporaryRef.current = nextTemporary;
          const next = composeDay(day.slots, dateRef.current, currentSettings, nextTemporary);
          setSlots(next);
          slotsRef.current = next;
          setTemporaryIds(nextTemporary);
          setVersion(day.version);
          versionRef.current = day.version;
          setSampleDay(day.sample);
          setNotice("別の端末の更新を読み込みました");
        })
        .catch(() => undefined);
    }, 8000);
    return () => clearInterval(timer);
  }, [status, date, locationId]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      event.preventDefault();
      undo();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function scheduleSave(next: Record<string, SlotState>) {
    dirtyRef.current = true;
    editLocation.current = locationRef.current;
    slotsRef.current = next;
    setSaveState("saving");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      void flush(false);
    }, 450);
  }

  async function flush(force: boolean) {
    if (flushing.current) return;
    if (conflictRef.current && !force) return;
    if (!dirtyRef.current && !force) return;
    const snapshot = slotsRef.current;
    const daily = dailyRef.current;
    if (!daily) return;
    const ver = versionRef.current;
    const day = dateRef.current;
    const loc = editLocation.current;
    flushing.current = true;
    setSaveState("saving");
    try {
      const saved = await api<{ version: number }>(`/api/days/${day}?location=${encodeURIComponent(loc)}`, {
        method: "PUT",
        body: JSON.stringify({
          slots: snapshot, version: ver, force, temporary: temporaryRef.current,
          dailyDuties: { support: daily.support.id, key: daily.key.id },
        }),
      });
      if (dateRef.current !== day || locationRef.current !== loc) return;
      versionRef.current = saved.version;
      setVersion(saved.version);
      dirtyRef.current = slotsRef.current !== snapshot;
      setConflict(false);
      conflictRef.current = false;
      if (!dirtyRef.current) {
        setSaveState("saved");
        setSavedAt(formatJaTime());
      }
    } catch (error) {
      if (dateRef.current !== day || locationRef.current !== loc) return;
      if (error instanceof ApiError && error.status === 409) {
        setEdit(null);
        setConflict(true);
        conflictRef.current = true;
        setSaveState("error");
        return;
      }
      if (error instanceof ApiError) setNotice(error.message);
      setSaveState("error");
      return;
    } finally {
      flushing.current = false;
    }
    if (dirtyRef.current && !conflictRef.current) void flush(false);
  }

  function replaceDay(nextSlots: Record<string, SlotState>, nextTemporary: string[], recordUndo: boolean, nextDaily = dailyRef.current) {
    if (!nextDaily || !dailyRef.current) return false;
    const current = slotsRef.current;
    const issue = workConflict(nextSlots, undefined, current);
    if (issue) {
      setNotice(issue);
      return false;
    }
    if (recordUndo) {
      undoRef.current.push({ slots: clone(current), temporary: [...temporaryRef.current], daily: dailyRef.current });
      if (undoRef.current.length > 30) undoRef.current.shift();
      setUndoCount(undoRef.current.length);
    }
    temporaryRef.current = nextTemporary;
    setTemporaryIds(nextTemporary);
    updateDaily(nextDaily);
    setNotice(null);
    setSlots(nextSlots);
    scheduleSave(nextSlots);
    return true;
  }

  function replaceSlot(next: SlotState, recordUndo: boolean) {
    const id = slotIdRef.current;
    if (!id || !dailyRef.current) return false;
    const current = slotsRef.current;
    const updated = { ...current, [id]: next };
    const issue = workConflict(updated, id, current);
    if (issue) {
      setNotice(issue);
      return false;
    }
    if (recordUndo) {
      undoRef.current.push({ slots: clone(current), temporary: [...temporaryRef.current], daily: dailyRef.current });
      if (undoRef.current.length > 30) undoRef.current.shift();
      setUndoCount(undoRef.current.length);
    }
    setNotice(null);
    setSlots(updated);
    scheduleSave(updated);
    return true;
  }

  function undo() {
    setEdit(null);
    const prev = undoRef.current[undoRef.current.length - 1];
    if (!prev || conflictRef.current) return;
    const issue = workConflict(prev.slots, undefined, slotsRef.current);
    if (issue) {
      setNotice(issue);
      return;
    }
    undoRef.current.pop();
    setUndoCount(undoRef.current.length);
    // Never submit a retired staff ID or the legacy review marker as a new assignment.
    const restored = { ...prev.daily };
    const available = dutyOptions(roster, settings?.managerStaffId);
    for (const role of DAILY_ROLES) {
      const current = dailyRef.current?.[role.id];
      const prior = restored[role.id];
      if (role.id === "key" && prior.id === UNASSIGNED_KEY.id) continue;
      if (current && current.id !== prior.id && !available.some((p) => p.id === prior.id)) {
        restored[role.id] = current;
        setNotice(`${role.label}は現在選べる職員から選び直してください。`);
      }
    }
    updateDaily(restored);
    temporaryRef.current = prev.temporary;
    setTemporaryIds(prev.temporary);
    setSlots(prev.slots);
    scheduleSave(prev.slots);
  }

  function addTemporary(people: PersonRef[]) {
    const ids = [...temporaryRef.current];
    for (const person of people) if (!ids.includes(person.id)) ids.push(person.id);
    replaceDay(addTemporaryToSlots(slotsRef.current, people), ids, true);
    setPicker(null);
  }

  function removeTemporary(id: string) {
    replaceDay(
      removeTemporaryFromSlots(slotsRef.current, id),
      temporaryRef.current.filter((item) => item !== id),
      true,
    );
  }

  function goDate(next: string) {
    void (async () => {
      await flush(false);
      if (dirtyRef.current || flushing.current || conflictRef.current) {
        setNotice("保存完了後にもう一度日付を変更してください。");
        return;
      }
      const query = new URLSearchParams();
      query.set("date", next);
      if (slotIdRef.current) query.set("slot", slotIdRef.current);
      router.push(`/?${query.toString()}`);
    })();
  }

  function chooseSlot(id: string) {
    setEdit(null);
    setSelectedSeats([]);
    setSeatPickerOpen(false);
    setSeatAssignMode(false);
    setSlotId(id);
    const query = new URLSearchParams(window.location.search);
    query.set("date", date);
    query.set("slot", id);
    router.replace(`/?${query.toString()}`, { scroll: false });
  }

  function askCopy(source: SlotState, label: string) {
    const id = slotIdRef.current;
    if (!id) return;
    const apply = () => {
      const current = slotsRef.current[id];
      const count = current?.quarterCount ?? source.quarterCount;
      if (replaceSlot(remapQuarter(source, count), true)) setNotice(`${label} をコピーしました`);
      setConfirm(null);
    };
    const current = slotsRef.current[id];
    if (current && slotHasPlacements(current)) {
      setConfirm({
        title: "配置をコピー",
        body: `この時間の配置を、${label}の内容で置き換えます。`,
        ok: "置き換える",
        run: apply,
      });
      return;
    }
    apply();
  }

  function copyPreviousSlot() {
    if (!settings || !slotId) return;
    const index = settings.slots.findIndex((item) => item.id === slotId);
    if (index <= 0) return;
    const previous = settings.slots[index - 1];
    const source = slots[previous.id];
    if (!source) return;
    askCopy(source, previous.label);
  }

  async function copyPreviousDay() {
    if (!settings || !slotId) return;
    try {
      const list = await api<{ days: { day: string }[] }>("/api/days");
      const prev = list.days
        .map((item) => item.day)
        .filter((day) => day < date)
        .sort()
        .at(-1);
      if (!prev) {
        setNotice("前の日の記録がありません");
        return;
      }
      const rec = await api<DayResponse>(`/api/days/${prev}`);
      const source = composeDay(rec.slots, prev, settings)[slotId];
      if (!source) {
        setNotice("その日のこの時間は見つかりません");
        return;
      }
      const label = settings.slots.find((item) => item.id === slotId)?.label ?? "";
      askCopy(source, `${formatJaDate(prev)} ${label}`);
    } catch (error) {
      setNotice(error instanceof ApiError ? error.message : "コピーできませんでした");
    }
  }

  async function reloadLatest() {
    if (!settings) return;
    const day = await api<DayResponse>(`/api/days/${date}`);
    if (day.date !== dateRef.current || locationId !== locationRef.current) return;
    updateDaily(resolveDailyDuties(day, settings, rosterRef.current));
    const nextTemporary = day.temporary ?? [];
    temporaryRef.current = nextTemporary;
    const next = composeDay(day.slots, date, settings, nextTemporary);
    setSlots(next);
    slotsRef.current = next;
    setTemporaryIds(nextTemporary);
    setVersion(day.version);
    versionRef.current = day.version;
    setSampleDay(day.sample);
    dirtyRef.current = false;
    setConflict(false);
    conflictRef.current = false;
    undoRef.current = [];
    setUndoCount(0);
    workUndoRef.current = [];
    setWorkUndoCount(0);
    setSaveState("saved");
    setSavedAt(formatJaTime());
    setNotice("最新の内容を読み込みました");
  }

  async function overwrite() {
    conflictRef.current = false;
    setConflict(false);
    dirtyRef.current = true;
    await flush(true);
  }

  if (status === "loading" || !settings || !slot || !slotId || !daily) {
    if (status === "error") {
      return (
        <div className="page">
          <div className="error-box">
            <p>{loadError || "読み込めませんでした"}</p>
            <button type="button" className="btn primary" onClick={() => setTick((value) => value + 1)}>
              再読み込み
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="page">
        <p className="loading">読み込んでいます…</p>
      </div>
    );
  }

  const options = dutyOptions(roster, settings.managerStaffId);
  const users = roster.filter((person) => person.kind === "user" && person.active);
  const staff = roster.filter((person) => person.kind === "staff" && person.active);
  const unplaced = unplacedAttendance(slot).filter((person) => matches(person, filter));
  const partial = partialAttendance(slot).filter((person) => matches(person, filter));
  const placed = placedAttendance(slot);
  const slotLabel = settings.slots.find((item) => item.id === slotId)?.label ?? "";
  const times = slotTimes(slotLabel);
  const slotIndex = settings.slots.findIndex((item) => item.id === slotId);
  const saveLabel =
    saveState === "saving" ? "保存中…" : saveState === "saved" ? `${savedAt} に保存しました` : saveState === "error" ? "保存できませんでした" : "変更すると保存されます";

  const total = dailyWorkers(slots);
  const other = workAssignments(slots, slotId);
  const here = workAssignments({ [slotId]: slot });
  const workAreas = regularAreas(slot.areas);
  const fixedAreas = specialAreasOf(slot.areas);
  const freeBoxes = freeBoxesOf(slot.areas);
  const trayBoxes = unplacedFreeBoxes(slot.areas);
  const cleaningArea = cleaningAreaOf(slot.areas);
  const cleaningVisible = showCleaningFrame(locationId, slotLabel);
  const regularChartVisible = showRegularChartBoxes(locationId, slotLabel);
  const displayNames = shortNameMap([
    ...slotDisplayPeople(slot),
    { id: daily.support.id, name: daily.support.name },
    { id: daily.key.id, name: daily.key.name },
  ]);
  const nameOf = (person: { id: string; name: string }) => shownName(person, displayNames);
  const scheduled = scheduledUserIds(schedule, weekdayMon1(date));
  const temporarySet = new Set(temporaryIds);
  const attendingIds = new Set(slot.attendance.map((person) => person.id));
  const tempChoices = temporaryCandidates(users.map(rowToRef), attendingIds, scheduled);
  const weekday = weekdayMon1(date);
  const markedTemporary = (person: PersonRef) => isTemporaryAttendee(person, scheduled, temporarySet, weekday);
  const spanWarning = edit ? applySpanEdit(slot, edit, settings.tables).error : "";
  const spanPreview = edit
    ? previewSpan(edit).map((piece) => ({
        label: placeCaption(piece.place, slot, settings.tables),
        text: isFullSpan(piece.start, piece.end, slot.quarterCount) ? "この時間の全部" : spanLabel(times, piece.start, piece.end),
      }))
    : [];
  const spanOptions = edit ? moveOptions(slot, settings, edit.person, edit.origin.place) : [];

  async function openPrint() {
    const error = printError(dailyWorkers(slotsRef.current));
    if (error) return setNotice(error);
    if (dirtyRef.current) await flush(false);
    if (dateRef.current !== date || locationRef.current !== locationId) return;
    if (dirtyRef.current || flushing.current || conflictRef.current) {
      return setNotice("保存完了後にもう一度印刷してください。");
    }
    router.push(`/print?date=${date}`);
  }

  function startFreeBoxDrag(event: React.PointerEvent, boxId: string) {
    if (event.button !== 0 || conflictRef.current) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, input, textarea, select, a")) return;
    event.preventDefault();
    event.stopPropagation();
    const pointerId = event.pointerId;
    function finish(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      const canvas = document.querySelector<HTMLElement>("[data-floor-canvas]");
      const id = slotIdRef.current;
      const current = id ? slotsRef.current[id] : undefined;
      if (!current) return;
      const draft = clone(current);
      const box = draft.areas.find((area) => area.id === boxId);
      if (!box) return;
      if (!canvas) {
        box.x = null;
        box.y = null;
        replaceSlot(draft, true);
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const inside = ev.clientX >= rect.left && ev.clientX <= rect.right && ev.clientY >= rect.top && ev.clientY <= rect.bottom;
      if (!inside) {
        box.x = null;
        box.y = null;
      } else {
        box.x = Math.min(100, Math.max(0, ((ev.clientX - rect.left) / rect.width) * 100));
        box.y = Math.min(100, Math.max(0, ((ev.clientY - rect.top) / rect.height) * 100));
      }
      replaceSlot(draft, true);
    }
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  }

  function patchSlot(recipe: (draft: SlotState) => void, recordUndo = false) {
    const id = slotIdRef.current;
    if (!id) return;
    const current = slotsRef.current[id];
    if (!current) return;
    const draft = clone(current);
    recipe(draft);
    replaceSlot(draft, recordUndo);
  }

  return (
    <div className={selected ? "page board armed" : "page board"}>
      {settings.demo && (
        <div className="banner">
          <p>
            いま入っている名前は見本です（架空の氏名）。実名は<Link href="/roster">名簿</Link>
            から取り込んでください。見本の人と、見本の日付の配置だけを消せます。
          </p>
          <div className="banner-actions">
            <button
              type="button"
              className="btn small danger"
              onClick={() =>
                setConfirm({
                  title: "見本を削除",
                  body: "見本の印が付いた人と、見本の日付の配置を削除します。自分で追加した名簿は残ります。名前を変えていても、見本の印が残っていれば削除されます。",
                  ok: "見本を削除",
                  danger: true,
                  run: () => {
                    void api("/api/demo", { method: "POST", body: JSON.stringify({ action: "wipe" }) }).then(() => {
                      setConfirm(null);
                      setTick((value) => value + 1);
                    });
                  },
                })
              }
            >
              見本を削除
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                void api("/api/demo", { method: "POST", body: JSON.stringify({ action: "dismiss" }) }).then(() => {
                  setSettings({ ...settings, demo: false });
                });
              }}
            >
              案内を閉じる
            </button>
          </div>
        </div>
      )}
      {conflict && (
        <div className="banner warn">
          <p>別の端末でこの日が更新されています。最新を読み込むか、この端末の内容で上書きできます。</p>
          <div className="banner-actions">
            <button type="button" className="btn small" onClick={() => void reloadLatest()}>
              最新を読み込む
            </button>
            <button type="button" className="btn small primary" onClick={() => void overwrite()}>
              この端末の内容で上書き
            </button>
          </div>
        </div>
      )}

      <div className="toolbar">
        <div className="date-nav">
          <button type="button" className="btn" onClick={() => goDate(addIsoDays(date, -1))} aria-label="前の日">
            前日
          </button>
          <label className="date-field">
            <span className="sr">{settings.facilityName}</span>
            <input type="date" value={date} onChange={(event) => event.target.value && goDate(event.target.value)} />
          </label>
          <strong className="date-label">{locationName} {formatJaDate(date)}</strong>
          {sampleDay && <em className="tag">見本</em>}
          <button type="button" className="btn" onClick={() => goDate(addIsoDays(date, 1))} aria-label="次の日">
            翌日
          </button>
          {date !== todayTokyo() && (
            <button type="button" className="btn" onClick={() => goDate(todayTokyo())}>
              今日
            </button>
          )}
        </div>
        <div className="toolbar-actions">
          <button type="button" className="btn" onClick={copyPreviousSlot} disabled={slotIndex <= 0}>
            前の時間をコピー
          </button>
          <button type="button" className="btn" onClick={() => void copyPreviousDay()}>
            前日の同じ時間をコピー
          </button>
          <button type="button" className="btn" onClick={undo} disabled={undoCount === 0}>
            元に戻す
          </button>
          <button type="button" className="btn" onClick={openPrint}>
            この日を印刷
          </button>
          <span className={saveState === "error" ? "save-state bad" : "save-state"}>{saveLabel}</span>
          {saveState === "error" && !conflict && (
            <button type="button" className="btn small" onClick={() => void flush(false)}>
              再保存
            </button>
          )}
        </div>
      </div>

      <section className="daily-duties" aria-label="全時間帯共通の担当">
        <strong>全時間帯共通</strong>
        {DAILY_ROLES.filter((role) => role.id !== "support").map((role) => {
          const selected = daily[role.id];
          const canClear = role.id === "key";
          const blank = canClear && selected.id === UNASSIGNED_KEY.id;
          const missing = !blank && !options.some((p) => p.id === selected.id);
          return (
            <label key={role.id}>
              {role.label}
              <select
                aria-label={role.label}
                value={selected.id}
                disabled={conflict}
                onChange={(event) => {
                  const id = event.target.value;
                  const person = canClear && id === UNASSIGNED_KEY.id ? UNASSIGNED_KEY : options.find((p) => p.id === id);
                  if (!person) return;
                  const next = { ...daily, [role.id]: person };
                  if (replaceDay({ ...slotsRef.current }, temporaryRef.current, true, next)) void flush(false);
                }}
              >
                {canClear && <option value={UNASSIGNED_KEY.id} aria-label="未選択">{blank ? "" : "未選択"}</option>}
                {missing && <option disabled value={selected.id}>{selected.name}</option>}
                {options.map((person, index) => (
                  <option key={person.id} value={person.id}>
                    {person.id === selected.id ? selected.name : person.name}{index === 0 && person.id ? "（管理者）" : ""}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
        {(() => {
          const role = DAILY_ROLES.find((item) => item.id === "support")!;
          const selected = daily[role.id];
          const missing = !options.some((p) => p.id === selected.id);
          return (
            <label className="daily-support">
              {role.label}
              <select
                aria-label={role.label}
                value={selected.id}
                disabled={conflict}
                onChange={(event) => {
                  const person = options.find((p) => p.id === event.target.value);
                  if (!person) return;
                  const next = { ...daily, [role.id]: person };
                  if (replaceDay({ ...slotsRef.current }, temporaryRef.current, true, next)) void flush(false);
                }}
              >
                {missing && <option disabled value={selected.id}>{selected.name}</option>}
                {options.map((person, index) => (
                  <option key={person.id} value={person.id}>
                    {person.id === selected.id ? selected.name : person.name}{index === 0 && person.id ? "（管理者）" : ""}
                  </option>
                ))}
              </select>
            </label>
          );
        })()}
        {DAILY_ROLES.some((role) => daily[role.id].id === "legacy:review") && (
          <span role="status">以前のメモから特定できません。担当者を選んでください。</span>
        )}
      </section>

      <div className="slot-tabs" role="tablist" aria-label="時間帯">
        {settings.slots.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={item.id === slotId}
            className={item.id === slotId ? "slot-tab active" : "slot-tab"}
            onClick={() => chooseSlot(item.id)}
          >
            {item.label}
            {slots[item.id] && slotHasPlacements(slots[item.id]) ? <i className="dot" /> : null}
          </button>
        ))}
      </div>
      {notice && <p role="alert" className="notice">{notice}</p>}
      <details className="help">
        <summary>使い方</summary>
        <ul>
          <li>右（狭い画面では上）の出勤者を、座席や作業場所へドラッグします。指でもマウスでも同じです。</li>
          <li>名前を軽く押してから、置きたい場所を押しても配置できます。もう一度その名前を押すと解除します。</li>
          <li>空いている席へ置くと、その時間の全部になります。すでに一部だけ入っている席には、空いている15分から入ります。</li>
          <li>置いた名前を押すと、開始・終了や、途中から別の席・作業場所へ移す時刻を変えられます。席から別の席へドラッグすると、移動先が入った状態で開きます。</li>
          <li>人がその時間ずっと入っている席へ、まだどこにもいない人を重ねると入れ替わります。出勤一覧へ戻すか、置いた名前を座席や作業場所の外へドラッグすると、その予定が外れます。席のすぐ外は、いちばん近い席や欄に入ります。</li>
          <li>まだ保存していない時間の出勤は、その曜日のスケジュールが初期値です。職員の当番は前の時間から写ります。座席ごと写すには「前の時間をコピー」です。</li>
          <li>右上の受入・サポート・送迎は職員だけを選べます。ここに入った職員は、その時間にほかの席・作業・担当へ置けません。外すとまた配置できます。</li>
          <li>右上は左が職員の担当、右がメモです。担当もメモも「＋ 職員」から職員を選びます。メモには複数の職員を入れられます。受入・サポート・送迎の制限はメモには付きません。以前の自由記述は消さず、欄の下に残します。既定の送迎メモの保存名は送迎のままです。＋ メモ欄を追加すると、欄を増やせます。</li>
          <li>座席の作業は「割り当てる」から始めます。席を押すか座席番号を選び、作業を指定して「座席表に反映」します。作業は席に付き、利用者を別の席へ移しても残ります。「終了」すると、いつもの配置に戻ります。</li>
          <li>席のない場所へ置くときは「自由配置を追加」します。作業名と利用者を入れ、枠をフロアの空きへドラッグします。枠には時間・作業・利用者名が残ります。</li>
          <li>松前の15:00-15:30は、施設内掃除の枠だけを出します。出勤の一覧から、掃除する利用者をその枠へ置きます。座席やほかの作業場所の記録は残します。</li>
        </ul>
      </details>

      {regularChartVisible && (
      <SeatWorkPanel
        tables={settings.tables}
        works={settings.works}
        seatWorks={slot.seatWorks ?? {}}
        selected={selectedSeats}
        workChoice={workChoice}
        pickerOpen={seatPickerOpen}
        assignMode={seatAssignMode}
        displayMode={workDisplay}
        canUndoWork={workUndoCount > 0}
        onSelected={setSelectedSeats}
        onWorkChoice={setWorkChoice}
        onPickerOpen={setSeatPickerOpen}
        onAssignMode={(on) => {
          setSeatAssignMode(on);
          setSeatPickerOpen(false);
          if (!on) setSelectedSeats([]);
        }}
        onDisplayMode={(mode) => {
          setWorkDisplay(mode);
          try {
            localStorage.setItem("seatWorkDisplay", mode);
          } catch {
            /* ignore */
          }
        }}
        onApply={() => {
          const id = slotIdRef.current;
          const current = id ? slotsRef.current[id] : undefined;
          if (!id || !current || selectedSeats.length === 0 || !workChoice) return;
          workUndoRef.current.push({ slotId: id, seatWorks: { ...(current.seatWorks ?? {}) } });
          if (workUndoRef.current.length > 30) workUndoRef.current.shift();
          setWorkUndoCount(workUndoRef.current.length);
          replaceSlot(
            { ...current, seatWorks: assignSeatWorks(current.seatWorks, selectedSeats, workIdFromChoice(workChoice)) },
            true,
          );
          setSelectedSeats([]);
        }}
        onUndoWork={() => {
          const prev = workUndoRef.current[workUndoRef.current.length - 1];
          const id = slotIdRef.current;
          const current = id ? slotsRef.current[id] : undefined;
          if (!prev || !id || !current || prev.slotId !== id) return;
          workUndoRef.current.pop();
          setWorkUndoCount(workUndoRef.current.length);
          replaceSlot({ ...current, seatWorks: { ...prev.seatWorks } }, true);
        }}
      />
      )}

      <div className="workspace">
        <div className="main-col">
          <div className="board-top">
            <p className="duty-line">
              <span>当番</span>
              {slot.staffOnDuty.length === 0 ? "未選択" : slot.staffOnDuty.map((person) => nameOf(person)).join("、")}
            </p>
            <SlotDuties
              slot={slot}
              staff={[...staff.map(rowToRef), ...slot.staffOnDuty.filter((person) => !staff.some((item) => item.id === person.id))]}
              nameOf={nameOf}
              onAdd={(role, person) => {
                const result = assignDuty(slot, role, person);
                if (result.error) setNotice(result.error);
                else replaceSlot(result.slot, true);
              }}
              onRemove={(role, id) => replaceSlot(removeDuty(slot, role, id), true)}
              onNoteLabel={(id, label) => {
                if (isDailyLabel(label)) {
                  setNotice("支援担当と鍵当番は全時間帯共通の欄で設定してください。");
                  return;
                }
                patchSlot((draft) => {
                  const found = draft.notes.find((item) => item.id === id);
                  if (found) found.label = label;
                });
              }}
              onNoteStaffAdd={(id, person) =>
                patchSlot((draft) => {
                  const found = draft.notes.find((item) => item.id === id);
                  if (!found || person.kind !== "staff") return;
                  const current = noteStaff(found);
                  if (current.some((item) => item.id === person.id)) return;
                  found.staff = [...current, { id: person.id, name: person.name, number: person.number, kind: "staff" }];
                }, true)
              }
              onNoteStaffRemove={(id, personId) =>
                patchSlot((draft) => {
                  const found = draft.notes.find((item) => item.id === id);
                  if (!found) return;
                  found.staff = noteStaff(found).filter((item) => item.id !== personId);
                }, true)
              }
              onNoteLegacyClear={(id) =>
                patchSlot((draft) => {
                  const found = draft.notes.find((item) => item.id === id);
                  if (found) found.value = "";
                }, true)
              }
              onNoteRemove={(id) =>
                patchSlot((draft) => {
                  draft.notes = draft.notes.filter((item) => item.id !== id);
                }, true)
              }
              onNoteAdd={() =>
                patchSlot((draft) => {
                  draft.notes.push({ id: newId("note"), label: "メモ", value: "", staff: [] });
                }, true)
              }
            />
          </div>

          {regularChartVisible && (
          <div className="paper-chart">
          <div className="floor-scroll">
            <FloorPlan
              tables={settings.tables}
              seats={slot.seats}
              times={times}
              overId={overId}
              selectedId={selected?.id ?? null}
              works={settings.works}
              seatWorks={slot.seatWorks ?? {}}
              displayMode={workDisplay}
              pickMode={seatAssignMode}
              pickedSeats={selectedSeats}
              freeBoxes={freeBoxes}
              nameOf={nameOf}
              onFreeBoxPointerDown={(event, boxId) => startFreeBoxDrag(event, boxId)}
              onSeatPick={(seat) =>
                setSelectedSeats((current) => (current.includes(seat) ? current.filter((item) => item !== seat) : [...current, seat].sort((a, b) => a - b)))
              }
              onPointerDown={bind}
            />
          </div>
          <div className="areas paper-areas">
            {workAreas.map((area, index) => (
              <AreaCard
                key={area.id}
                area={area}
                overId={overId}
                selectedId={selected?.id ?? null}
                times={times}
                count={slot.quarterCount}
                onPointerDown={bind}
                nameOf={nameOf}
                contextNames={slotDisplayPeople(slot).map((person) => person.name)}
                onChange={(patch) =>
                  patchSlot((draft) => {
                    const found = draft.areas.find((item) => item.id === area.id);
                    if (!found) return;
                    if (patch.name != null) found.name = patch.name;
                    if (patch.workType !== undefined) found.workType = patch.workType;
                    if (patch.tanto != null) found.tanto = patch.tanto;
                  })
                }
                onMove={(dir) =>
                  patchSlot((draft) => {
                    const regular = regularAreas(draft.areas);
                    const from = regular.findIndex((item) => item.id === area.id);
                    const to = from + dir;
                    if (from < 0 || to < 0 || to >= regular.length) return;
                    const [item] = regular.splice(from, 1);
                    regular.splice(to, 0, item);
                    draft.areas = [...regular, ...freeBoxesOf(draft.areas), ...specialAreasOf(draft.areas), cleaningAreaOf(draft.areas)];
                  }, true)
                }
                onRemove={() => {
                  if (isSpecialAreaId(area.id)) return;
                  const run = () => {
                    patchSlot((draft) => {
                      const removed = draft.areas.find((item) => item.id === area.id);
                      draft.areas = draft.areas.filter((item) => item.id !== area.id);
                      if (!removed) return;
                      for (const person of removed.people) {
                        if (person.kind !== "staff" && !draft.attendance.some((item) => item.id === person.id)) {
                          draft.attendance.push({ id: person.id, name: person.name, number: person.number, kind: person.kind });
                        }
                      }
                    }, true);
                    setConfirm(null);
                  };
                  if (area.people.length || area.staff.length || area.tanto.trim()) {
                    setConfirm({
                      title: "作業場所を削除",
                      body: `「${areaLabel(area)}」を削除します。中にいる人は未配置に戻します。`,
                      ok: "削除",
                      danger: true,
                      run,
                    });
                  } else run();
                }}
                canUp={index > 0}
                canDown={index < workAreas.length - 1}
              />
            ))}
            <button
              type="button"
              className="btn add-area"
              onClick={() =>
                patchSlot((draft) => {
                  draft.areas = [
                    ...regularAreas(draft.areas),
                    {
                      id: newId("area"),
                      name: "新しい作業場所",
                      workType: "",
                      tanto: "",
                      people: [],
                      staff: [],
                    },
                    ...freeBoxesOf(draft.areas),
                    ...specialAreasOf(draft.areas),
                    cleaningAreaOf(draft.areas),
                  ];
                }, true)
              }
            >
              作業場所を追加
            </button>
          </div>
          </div>
          )}

          {regularChartVisible && (
          <section className="free-tray" aria-label="自由配置">
            <div className="free-tray-head">
              <h2>自由配置</h2>
              <button
                type="button"
                className="btn small"
                disabled={freeBoxes.length >= FREE_BOX_LIMIT}
                onClick={() =>
                  patchSlot((draft) => {
                    if (freeBoxesOf(draft.areas).length >= FREE_BOX_LIMIT) return;
                    draft.areas = [
                      ...regularAreas(draft.areas),
                      ...freeBoxesOf(draft.areas),
                      emptyFreeBox(newId("free")),
                      ...specialAreasOf(draft.areas),
                      cleaningAreaOf(draft.areas),
                    ];
                  }, true)
                }
              >
                自由配置を追加
              </button>
            </div>
            <p className="muted">席のない場所へ置く枠です。作業名と利用者を入れ、枠をフロアの空きへドラッグします。</p>
            <div className="free-tray-list">
              {trayBoxes.map((box) => (
                <article
                  key={box.id}
                  className={overId === `area-people:${box.id}` ? "free-box over" : "free-box"}
                  data-drop={`area-people:${box.id}`}
                >
                  <header className="free-box-head" onPointerDown={(event) => startFreeBoxDrag(event, box.id)}>
                    <input
                      className="text"
                      value={box.name}
                      maxLength={40}
                      aria-label="自由配置の作業名"
                      onChange={(event) =>
                        patchSlot((draft) => {
                          const found = draft.areas.find((item) => item.id === box.id);
                          if (found) found.name = event.target.value.slice(0, 40);
                        })
                      }
                    />
                    <button
                      type="button"
                      className="btn small"
                      onClick={() =>
                        patchSlot((draft) => {
                          const removed = draft.areas.find((item) => item.id === box.id);
                          draft.areas = draft.areas.filter((item) => item.id !== box.id);
                          if (!removed) return;
                          for (const person of removed.people) {
                            if (person.kind !== "staff" && !draft.attendance.some((item) => item.id === person.id)) {
                              draft.attendance.push({ id: person.id, name: person.name, number: person.number, kind: person.kind });
                            }
                          }
                        }, true)
                      }
                    >
                      削除
                    </button>
                  </header>
                  {box.people.map((person) => (
                    <PersonChip
                      key={`${person.id}-${person.start}`}
                      person={person}
                      displayName={nameOf(person)}
                      selected={selected?.id === person.id}
                      onPointerDown={bind}
                      drag={{ kind: "placed", place: { type: "area-people", areaId: box.id }, start: person.start, end: person.end }}
                      extra={shortLabel(person, slot.quarterCount, times)}
                    />
                  ))}
                  {box.people.length === 0 && <span className="muted">利用者をドロップ</span>}
                </article>
              ))}
              {freeBoxes.filter((box) => box.x != null && box.y != null).map((box) => (
                <article key={`placed-${box.id}`} className="free-box placed-note">
                  <header className="free-box-head" onPointerDown={(event) => startFreeBoxDrag(event, box.id)}>
                    <input
                      className="text"
                      value={box.name}
                      maxLength={40}
                      aria-label="自由配置の作業名"
                      onChange={(event) =>
                        patchSlot((draft) => {
                          const found = draft.areas.find((item) => item.id === box.id);
                          if (found) found.name = event.target.value.slice(0, 40);
                        })
                      }
                    />
                    <button
                      type="button"
                      className="btn small"
                      onClick={() =>
                        patchSlot((draft) => {
                          const found = draft.areas.find((item) => item.id === box.id);
                          if (found) {
                            found.x = null;
                            found.y = null;
                          }
                        }, true)
                      }
                    >
                      枠へ戻す
                    </button>
                  </header>
                  <span>{box.people[0] ? nameOf(box.people[0]) : "利用者未設定"}</span>
                </article>
              ))}
            </div>
          </section>
          )}

          {cleaningVisible && (
            <article
              className="cleaning-frame solo"
              aria-label="施設内掃除"
              data-drop={`area-people:${cleaningArea.id}`}
              onPointerDown={(event) => {
                if ((event.target as HTMLElement | null)?.closest("[data-person-id]")) return;
                bind(event, null);
              }}
            >
              <h2>施設内掃除</h2>
              <p className="muted">15:00-15:30 の松前だけ、特定の利用者を入れます。</p>
              <div
                className={overId === `area-people:${cleaningArea.id}` ? "people-zone over" : "people-zone"}
                data-drop={`area-people:${cleaningArea.id}`}
              >
                {cleaningArea.people.map((person) => (
                  <PersonChip
                    key={`${person.id}-${person.start}`}
                    person={person}
                    displayName={nameOf(person)}
                    selected={selected?.id === person.id}
                    temporary={markedTemporary(person)}
                    onPointerDown={bind}
                    drag={{ kind: "placed", place: { type: "area-people", areaId: cleaningArea.id }, start: person.start, end: person.end }}
                    extra={alwaysTimeLabel(person, times)}
                  />
                ))}
                {cleaningArea.people.length === 0 && <span className="muted">掃除する利用者をドロップ</span>}
              </div>
            </article>
          )}

          {regularChartVisible && (
          <div className="special-areas">
            {fixedAreas.map((area) => (
              <SpecialAreaBox
                key={area.id}
                area={area}
                overId={overId}
                selectedId={selected?.id ?? null}
                times={times}
                count={slot.quarterCount}
                temporaryIds={temporarySet}
                markedTemporary={markedTemporary}
                nameOf={nameOf}
                onPointerDown={bind}
                onTime={(timeStart, timeEnd) =>
                  patchSlot((draft) => {
                    const found = draft.areas.find((item) => item.id === area.id);
                    if (found) {
                      found.timeStart = timeStart;
                      found.timeEnd = timeEnd;
                    }
                  }, true)
                }
                onTanto={(tanto) =>
                  patchSlot((draft) => {
                    const found = draft.areas.find((item) => item.id === area.id);
                    if (found) found.tanto = tanto;
                  })
                }
              />
            ))}
          </div>
          )}

          <label className="memo">
            特別事項メモ
            <textarea
              value={slot.memo}
              maxLength={2000}
              rows={3}
              onChange={(event) =>
                patchSlot((draft) => {
                  draft.memo = event.target.value;
                })
              }
            />
          </label>
        </div>

        <aside className="dock">
          <div
            className={`daily-workers${total > WORKER_LIMIT ? " exceeded" : total === WORKER_LIMIT ? " full" : ""}`}
            role="status"
            aria-atomic="true"
          >
            <div>
              当日就労人数
              <small>{total > WORKER_LIMIT ? `印刷NG・上限${WORKER_LIMIT}人` : total === WORKER_LIMIT ? "上限到達・印刷可" : "全時間帯の実人数"}</small>
            </div>
            <strong>
              {total}
              <span>人</span>
            </strong>
          </div>
          <section className={overId === "pool" ? "dock-block over" : "dock-block"} data-drop="pool">
            <div className="dock-head">
              <h2>出勤</h2>
              <button type="button" className="btn small primary" onClick={() => setPicker("users")}>
                出勤を選ぶ
              </button>
              <button type="button" className="btn small" onClick={() => setPicker("temporary")}>
                臨時出席を追加
              </button>
            </div>
            <p className="muted">
              未配置 {unplacedAttendance(slot).length} / 一部 {partialAttendance(slot).length} / 出勤 {slot.attendance.length}
            </p>
            {weekdayMon1(date) && (
              <p className="muted">初期の出勤は{weekdayLabels[String(weekdayMon1(date))]}曜の予定です。変えた人数は、この日だけに残ります。</p>
            )}
            <p className="muted">曜日の予定にいない名簿の人は、「臨時出席を追加」でこの日だけ出席にできます。曜日別スケジュールは変わりません。</p>
            <input
              className="text"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="名前で絞り込み"
              aria-label="出勤者を絞り込み"
            />
            <h3>未配置</h3>
            <div className="chip-col">
              {unplaced.map((person) => (
                <PersonChip
                  {...attendanceWork(here, other, person.id)}
                  key={person.id}
                  person={person}
                  displayName={nameOf(person)}
                  selected={selected?.id === person.id}
                  onPointerDown={bind}
                  temporary={markedTemporary(person)}
                  onRemove={
                    person.kind === "guest"
                      ? () => replaceSlot(removePersonEntirely(slot, person.id), true)
                      : markedTemporary(person)
                        ? () => removeTemporary(person.id)
                        : undefined
                  }
                  removeLabel={markedTemporary(person) ? "臨時を解除" : "削除"}
                />
              ))}
              {unplaced.length === 0 && <p className="muted">未配置の人はいません。出勤を選ぶか、配置済みの人を戻してください。</p>}
            </div>
            <h3>一部配置</h3>
            <div className="chip-col">
              {partial.map((person) => (
                <PersonChip
                  {...attendanceWork(here, other, person.id)}
                  key={person.id}
                  person={person}
                  displayName={nameOf(person)}
                  selected={selected?.id === person.id}
                  onPointerDown={bind}
                  extra={locationLabel(slot, person.id, settings.tables, times)}
                  temporary={markedTemporary(person)}
                  onRemove={() =>
                    markedTemporary(person) ? removeTemporary(person.id) : replaceSlot(movePerson(slot, person, { type: "pool" }), true)
                  }
                  removeLabel={markedTemporary(person) ? "臨時を解除" : "外す"}
                />
              ))}
              {partial.length === 0 && <p className="muted">途中までの人はいません。</p>}
            </div>
            <h3>配置済み</h3>
            <div className="chip-col">
              {placed.map((person) => (
                <PersonChip
                  {...attendanceWork(here, other, person.id)}
                  key={person.id}
                  person={person}
                  displayName={nameOf(person)}
                  selected={selected?.id === person.id}
                  onPointerDown={bind}
                  extra={locationLabel(slot, person.id, settings.tables, times)}
                  temporary={markedTemporary(person)}
                  onRemove={() =>
                    markedTemporary(person) ? removeTemporary(person.id) : replaceSlot(movePerson(slot, person, { type: "pool" }), true)
                  }
                  removeLabel={markedTemporary(person) ? "臨時を解除" : "外す"}
                />
              ))}
            </div>
            <form
              className="one-off"
              onSubmit={(event) => {
                event.preventDefault();
                const name = guestName.trim().slice(0, 40);
                if (!name) return;
                patchSlot((draft) => {
                  draft.attendance.push({ id: newId("once"), name, number: null, kind: "guest" });
                }, true);
                setGuestName("");
              }}
            >
              <input
                value={guestName}
                onChange={(event) => setGuestName(event.target.value)}
                placeholder="名簿外の名前"
                aria-label="名簿外の名前"
                maxLength={40}
                autoComplete="off"
              />
              <button type="submit" className="btn small">
                追加
              </button>
            </form>
          </section>

          <section className={overId === "duty" ? "dock-block over" : "dock-block"} data-drop="duty">
            <div className="dock-head">
              <h2>職員</h2>
              <button type="button" className="btn small" onClick={() => setPicker("staff")}>
                職員を選ぶ
              </button>
            </div>
            <div className="chip-col">
              {slot.staffOnDuty.map((person) => (
                <PersonChip
                  key={person.id}
                  person={person}
                  displayName={nameOf(person)}
                  selected={selected?.id === person.id}
                  onPointerDown={bind}
                  extra={dutyRoleOf(slot, person.id) ? dutyLabel(dutyRoleOf(slot, person.id)!) : locationLabel(slot, person.id, settings.tables, times)}
                  onRemove={person.id.startsWith("once") ? () => replaceSlot(removePersonEntirely(slot, person.id), true) : undefined}
                  removeLabel="削除"
                />
              ))}
              {slot.staffOnDuty.length === 0 && <p className="muted">この時間の職員は未選択です。</p>}
            </div>
            <form
              className="one-off"
              onSubmit={(event) => {
                event.preventDefault();
                const name = staffName.trim().slice(0, 40);
                if (!name) return;
                patchSlot((draft) => {
                  draft.staffOnDuty.push({ id: newId("once"), name, number: null, kind: "staff" });
                }, true);
                setStaffName("");
              }}
            >
              <input
                value={staffName}
                onChange={(event) => setStaffName(event.target.value)}
                placeholder="名簿外の職員"
                aria-label="名簿外の職員"
                maxLength={40}
                autoComplete="off"
              />
              <button type="submit" className="btn small">
                追加
              </button>
            </form>
          </section>
        </aside>
      </div>

      {selected && (
        <p className="armed-hint">「{nameOf(selected)}」の配置先をタップしてください。同じ名前をもう一度押すと解除します。</p>
      )}
      {ghost && (
        <div className="ghost" style={{ left: ghost.x, top: ghost.y }}>
          {nameOf(ghost.person)}
        </div>
      )}
      {picker === "users" && (
        <PeoplePicker
          title="出勤する利用者"
          note="チェックを外すと、その人の座席や作業場所も外れます。"
          people={[
            ...users.map(rowToRef),
            ...slot.attendance.filter((person) => person.kind === "guest"),
          ]}
          selectedIds={slot.attendance.map((person) => person.id)}
          onClose={() => setPicker(null)}
          onApply={(people) => {
            replaceSlot(setAttendance(slot, people), true);
            setPicker(null);
          }}
        />
      )}
      {picker === "temporary" && (
        <PeoplePicker
          title="臨時出席を追加"
          note="名簿にいて、この曜日の予定に入っていない人を、この日だけ出席にします。曜日別スケジュールは変わりません。"
          people={tempChoices}
          selectedIds={[]}
          onClose={() => setPicker(null)}
          onApply={(people) => addTemporary(people)}
        />
      )}
      {picker === "staff" && (
        <PeoplePicker
          title="この時間の職員"
          people={[...staff.map(rowToRef), ...slot.staffOnDuty.filter((person) => !staff.some((item) => item.id === person.id))]}
          selectedIds={slot.staffOnDuty.map((person) => person.id)}
          onClose={() => setPicker(null)}
          onApply={(people) => {
            replaceSlot(setStaffOnDuty(slot, people), true);
            setPicker(null);
          }}
        />
      )}
      {edit && (
        <SpanEditor
          person={edit.person}
          times={times}
          count={slot.quarterCount}
          start={edit.start}
          end={edit.end}
          target={edit.target ? placeId(edit.target) : ""}
          split={edit.split}
          options={spanOptions}
          preview={spanPreview}
          warning={spanWarning}
          onStart={(value) =>
            setEdit((current) => (current ? { ...current, start: value, end: Math.max(current.end, value + 1), target: null, split: value } : current))
          }
          onEnd={(value) => setEdit((current) => (current ? { ...current, end: value, target: null, split: current.start } : current))}
          onTarget={(value) => setEdit((current) => (current ? { ...current, target: value ? parsePlaceId(value) : null, split: current.start } : current))}
          onSplit={(value) => setEdit((current) => (current ? { ...current, split: value } : current))}
          onSave={() => {
            const result = applySpanEdit(slot, edit, settings.tables);
            if (!result.error && replaceSlot(result.slot, true)) setEdit(null);
          }}
          onDelete={() => {
            if (replaceSlot(removeSpanAt(slot, edit.person.id, edit.origin.place, edit.origin.start), true)) setEdit(null);
          }}
          onClose={() => setEdit(null)}
        />
      )}
      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          body={confirm.body}
          ok={confirm.ok}
          danger={confirm.danger}
          onCancel={() => setConfirm(null)}
          onConfirm={confirm.run}
        />
      )}
    </div>
  );
}

function SlotDuties({
  slot,
  staff,
  nameOf,
  onAdd,
  onRemove,
  onNoteLabel,
  onNoteStaffAdd,
  onNoteStaffRemove,
  onNoteLegacyClear,
  onNoteRemove,
  onNoteAdd,
}: {
  slot: SlotState;
  staff: PersonRef[];
  nameOf: (person: { id: string; name: string }) => string;
  onAdd: (role: DutyRole, person: PersonRef) => void;
  onRemove: (role: DutyRole, id: string) => void;
  onNoteLabel: (id: string, label: string) => void;
  onNoteStaffAdd: (id: string, person: PersonRef) => void;
  onNoteStaffRemove: (id: string, personId: string) => void;
  onNoteLegacyClear: (id: string) => void;
  onNoteRemove: (id: string) => void;
  onNoteAdd: () => void;
}) {
  const duties = slot.duties ?? emptyDuties();
  const taken = new Set([...duties.reception, ...duties.support, ...duties.transport].map((person) => person.id));
  const staffChoices = staff.filter((person) => person.kind === "staff");
  const [openPicker, setOpenPicker] = useState<string | null>(null);
  return (
    <section className="slot-duties" aria-label="職員の担当とメモ">
      <div className="slot-duty-col">
        <h2>職員の担当</h2>
        {DUTY_ROLES.map((role) => {
          const choices = staffChoices.filter((person) => !taken.has(person.id));
          const pickerId = `duty:${role.id}`;
          return (
            <div key={role.id} className="duty-card">
              <strong>{role.label}</strong>
              <div className="slot-duty-people">
                {duties[role.id].map((person) => (
                  <span key={person.id} className="slot-duty-person">
                    {nameOf(person)}
                    <button type="button" className="icon-btn" aria-label={`${person.name}を${role.label}から外す`} onClick={() => onRemove(role.id, person.id)}>
                      ×
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  className="btn small duty-add"
                  aria-expanded={openPicker === pickerId}
                  aria-label={`${role.label}に職員を追加`}
                  onClick={() => setOpenPicker((current) => (current === pickerId ? null : pickerId))}
                >
                  ＋ 職員
                </button>
              </div>
              {openPicker === pickerId && (
                <div className="staff-pick" role="listbox" aria-label={`${role.label}の職員`}>
                  {choices.length === 0 && <p className="muted">選べる職員はいません。</p>}
                  {choices.map((person) => (
                    <button
                      key={person.id}
                      type="button"
                      onClick={() => {
                        onAdd(role.id, person);
                        setOpenPicker(null);
                      }}
                    >
                      {person.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="slot-memo-col">
        <h2>メモ</h2>
        {slot.notes.map((note) => {
          const shown = displayNoteLabel(note.label);
          const pickerId = `note:${note.id}`;
          const chosen = noteStaff(note);
          const chosenIds = new Set(chosen.map((person) => person.id));
          const choices = staffChoices.filter((person) => !chosenIds.has(person.id));
          const leftover = note.value.trim();
          return (
            <div key={note.id} className="memo-row">
              <div className="memo-row-head">
                <input
                  className="note-label"
                  aria-label="メモ欄の名前"
                  value={shown}
                  maxLength={30}
                  onChange={(event) => onNoteLabel(note.id, event.target.value)}
                />
                <button type="button" className="icon-btn" aria-label="このメモ欄を削除" onClick={() => onNoteRemove(note.id)}>
                  ×
                </button>
              </div>
              <div className="slot-duty-people">
                {chosen.map((person) => (
                  <span key={person.id} className="slot-duty-person">
                    {nameOf(person)}
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`${person.name}を${shown}から外す`}
                      onClick={() => onNoteStaffRemove(note.id, person.id)}
                    >
                      ×
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  className="btn small duty-add"
                  aria-expanded={openPicker === pickerId}
                  aria-label={`${shown}に職員を追加`}
                  onClick={() => setOpenPicker((current) => (current === pickerId ? null : pickerId))}
                >
                  ＋ 職員
                </button>
              </div>
              {leftover && (
                <p className="memo-legacy">
                  <span>以前のメモ: {leftover}</span>
                  <button type="button" className="icon-btn" aria-label={`${shown}の以前のメモを消す`} onClick={() => onNoteLegacyClear(note.id)}>
                    ×
                  </button>
                </p>
              )}
              {openPicker === pickerId && (
                <div className="staff-pick" role="listbox" aria-label={`${shown}の職員`}>
                  {choices.length === 0 && <p className="muted">選べる職員はいません。</p>}
                  {choices.map((person) => (
                    <button
                      key={person.id}
                      type="button"
                      onClick={() => {
                        onNoteStaffAdd(note.id, person);
                        setOpenPicker(null);
                      }}
                    >
                      {person.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        <button type="button" className="btn small" onClick={onNoteAdd}>
          ＋ メモ欄を追加
        </button>
      </div>
    </section>
  );
}

function rowToRef(person: PersonRow): PersonRef {
  return { id: person.id, name: person.name, number: person.number, kind: person.kind };
}

function matches(person: PersonRef, query: string): boolean {
  const q = query.trim();
  if (!q) return true;
  return personLabel(person).includes(q);
}

function shortLabel(person: TimedPerson, count: number, times: string[]) {
  if (isFullSpan(person.start, person.end, count)) return undefined;
  return spanLabel(times, person.start, person.end) || undefined;
}

function alwaysTimeLabel(person: TimedPerson, times: string[]) {
  return spanLabel(times, person.start, person.end) || undefined;
}

function activityTimeLabel(area: WorkArea, times: string[], count: number) {
  if (area.timeStart != null && area.timeEnd != null && area.timeEnd > area.timeStart) {
    return spanLabel(times, area.timeStart, area.timeEnd);
  }
  const rows = [...area.people, ...area.staff];
  if (rows.length === 0) return spanLabel(times, 0, count);
  const start = Math.min(...rows.map((person) => person.start));
  const end = Math.max(...rows.map((person) => person.end));
  return spanLabel(times, start, end);
}

function placeId(place: PlaceTarget): string {
  if (place.type === "seat") return `seat:${place.key}`;
  return `${place.type}:${place.areaId}`;
}

function moveOptions(slot: SlotState, settings: Settings, person: PersonRef, origin: PlaceTarget) {
  const options: { id: string; label: string }[] = [];
  for (const table of settings.tables) {
    for (const seat of table.seats) {
      const key = `${table.id}:${seat}`;
      if (origin.type === "seat" && origin.key === key) continue;
      options.push({ id: `seat:${key}`, label: `${table.label} ${seat}番` });
    }
  }
  for (const area of slot.areas) {
    if (person.kind === "staff") {
      if (!(origin.type === "area-staff" && origin.areaId === area.id)) {
        options.push({ id: `area-staff:${area.id}`, label: `${areaLabel(area)}（職員）` });
      }
    } else if (!(origin.type === "area-people" && origin.areaId === area.id)) {
      options.push({ id: `area-people:${area.id}`, label: areaLabel(area) });
    }
  }
  return options;
}

function PersonChip({
  workType,
  mixed,
  otherType,
  person,
  displayName,
  selected,
  extra,
  drag,
  temporary,
  onPointerDown,
  onRemove,
  removeLabel = "外す",
}: {
  person: PersonRef;
  displayName?: string;
  selected: boolean;
  extra?: string;
  drag?: DragPerson["drag"];
  temporary?: boolean;
  workType?: WorkArea["workType"];
  otherType?: WorkArea["workType"];
  mixed?: boolean;
  onPointerDown: (event: React.PointerEvent, person: DragPerson | null) => void;
  onRemove?: () => void;
  removeLabel?: string;
}) {
  const className = [
    "chip",
    person.kind === "staff" ? "staff" : "",
    person.kind === "guest" ? "guest" : "",
    selected ? "selected" : "",
    drag?.kind === "placed" && extra ? "short" : "",
    temporary ? "temporary" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const dragPerson: DragPerson = { ...person, drag: drag ?? { kind: "list" } };
  return (
    <div
      className={className}
      data-work-type={workType}
      data-other-type={otherType}
      data-person-id={person.id}
      onPointerDown={(event) => onPointerDown(event, dragPerson)}
    >
      <span className="chip-name">{displayName ?? person.name}</span>
      {temporary && <em className="tag">臨時</em>}
      {otherType && <small>{mixed ? "要修正：就労と支援が重複" : `別時間に${otherType}`}</small>}
      {extra && extra !== "未配置" && <span className="chip-loc">{extra}</span>}
      {onRemove && (
        <button type="button" className="icon-btn" onClick={onRemove}>
          {removeLabel}
        </button>
      )}
    </div>
  );
}

function SpecialAreaBox({
  area,
  overId,
  selectedId,
  times,
  count,
  temporaryIds,
  markedTemporary,
  nameOf,
  onPointerDown,
  onTanto,
  onTime,
}: {
  area: WorkArea;
  overId: string | null;
  selectedId: string | null;
  times: string[];
  count: number;
  temporaryIds: Set<string>;
  markedTemporary: (person: PersonRef) => boolean;
  nameOf: (person: { id: string; name: string }) => string;
  onPointerDown: (event: React.PointerEvent, person: DragPerson | null) => void;
  onTanto: (tanto: string) => void;
  onTime: (timeStart: number | null, timeEnd: number | null) => void;
}) {
  const peopleId = `area-people:${area.id}`;
  const staffId = `area-staff:${area.id}`;
  const tantoId = `tanto:${area.id}`;
  const monitoring = area.id === "area-monitoring";
  const showTanto = area.id !== "area-meeting";
  const activityTime = activityTimeLabel(area, times, count);
  return (
    <article className={`special-box special-${area.id}`} aria-label={area.name}>
      <h3>{area.name}</h3>
      {activityTime && <p className="special-time">{activityTime}</p>}
      {monitoring && (
        <div className="special-time-set">
          <label>
            開始
            <select
              aria-label="モニタリングの開始"
              value={area.timeStart ?? 0}
              onChange={(event) => {
                const start = Number(event.target.value);
                const end = Math.max(area.timeEnd ?? count, start + 1);
                onTime(start, Math.min(end, count));
              }}
            >
              {times.slice(0, -1).map((time, index) => (
                <option key={time} value={index}>{time}</option>
              ))}
            </select>
          </label>
          <label>
            終了
            <select
              aria-label="モニタリングの終了"
              value={area.timeEnd ?? count}
              onChange={(event) => {
                const end = Number(event.target.value);
                const start = Math.min(area.timeStart ?? 0, end - 1);
                onTime(Math.max(start, 0), end);
              }}
            >
              {times.slice(1).map((time, index) => (
                <option key={time} value={index + 1}>{time}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      <p className="muted">固定の場所です。名前の変更・移動・削除はできません。</p>
      {showTanto && (
        <label className="tanto">
          {monitoring ? "外部の人" : "担当"}
          <input
            data-drop={tantoId}
            className={overId === tantoId ? "over" : ""}
            value={area.tanto}
            maxLength={200}
            onChange={(event) => onTanto(event.target.value)}
          />
        </label>
      )}
      <div className={overId === peopleId ? "people-zone over" : "people-zone"} data-drop={peopleId}>
        {area.people.map((person) => (
          <PersonChip
            key={`${person.id}-${person.start}`}
            person={person}
            displayName={nameOf(person)}
            selected={selectedId === person.id}
            temporary={markedTemporary(person)}
            onPointerDown={onPointerDown}
            drag={{ kind: "placed", place: { type: "area-people", areaId: area.id }, start: person.start, end: person.end }}
            extra={alwaysTimeLabel(person, times)}
          />
        ))}
        {area.people.length === 0 && <span className="muted">利用者をドロップ</span>}
      </div>
      <div className={overId === staffId ? "staff-zone over" : "staff-zone"} data-drop={staffId}>
        <span className="zone-label">職員</span>
        {area.staff.map((person) => (
          <PersonChip
            key={`${person.id}-${person.start}`}
            person={person}
            displayName={nameOf(person)}
            selected={selectedId === person.id}
            onPointerDown={onPointerDown}
            drag={{ kind: "placed", place: { type: "area-staff", areaId: area.id }, start: person.start, end: person.end }}
            extra={alwaysTimeLabel(person, times)}
          />
        ))}
      </div>
    </article>
  );
}

function AreaCard({
  area,
  overId,
  selectedId,
  times,
  count,
  canUp,
  canDown,
  nameOf,
  contextNames,
  onPointerDown,
  onChange,
  onMove,
  onRemove,
}: {
  area: WorkArea;
  overId: string | null;
  selectedId: string | null;
  times: string[];
  count: number;
  canUp: boolean;
  canDown: boolean;
  nameOf: (person: { id: string; name: string }) => string;
  contextNames: string[];
  onPointerDown: (event: React.PointerEvent, person: DragPerson | null) => void;
  onChange: (patch: Partial<Pick<WorkArea, "name" | "tanto" | "workType">>) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const peopleId = `area-people:${area.id}`;
  const staffId = `area-staff:${area.id}`;
  const tantoId = `tanto:${area.id}`;
  const staffBeside = areaStaffBeside(area, nameOf, contextNames);
  return (
    <article className="area-card">
      <div className="area-title-row">
        <strong>{areaLabel(area)}</strong>
        {staffBeside && <span className="area-staff-beside">{staffBeside}</span>}
      </div>
      <div className="company-fields">
        <label>
          就労先企業
          <input className="text" value={area.name} maxLength={40} onChange={(event) => onChange({ name: event.target.value })} />
        </label>
        <label>
          就労種別
          <select value={area.workType ?? ""} onChange={(event) => onChange({ workType: event.target.value as WorkArea["workType"] })}>
            <option value="">空欄</option>
            <option>就労</option>
            <option>支援</option>
          </select>
        </label>
      </div>
      <div className="area-head">
        <button type="button" className="btn small" onClick={() => onMove(-1)} disabled={!canUp}>
          上へ
        </button>
        <button type="button" className="btn small" onClick={() => onMove(1)} disabled={!canDown}>
          下へ
        </button>
        <button type="button" className="btn small" onClick={onRemove}>
          削除
        </button>
      </div>
      <label className="tanto">
        担当
        <input
          data-drop={tantoId}
          className={overId === tantoId ? "over" : ""}
          value={area.tanto}
          maxLength={200}
          onChange={(event) => onChange({ tanto: event.target.value })}
        />
      </label>
      <div className={overId === peopleId ? "people-zone offsite-people over" : "people-zone offsite-people"} data-drop={peopleId}>
        {area.people.map((person) => (
          <PersonChip
            key={`${person.id}-${person.start}`}
            person={person}
            displayName={nameOf(person)}
            workType={person.kind === "staff" ? undefined : area.workType}
            selected={selectedId === person.id}
            onPointerDown={onPointerDown}
            drag={{ kind: "placed", place: { type: "area-people", areaId: area.id }, start: person.start, end: person.end }}
            extra={shortLabel(person, count, times)}
          />
        ))}
        {area.people.length === 0 && <span className="muted">利用者をドロップ</span>}
      </div>
      <div className={overId === staffId ? "staff-zone over" : "staff-zone"} data-drop={staffId}>
        <span className="zone-label">職員</span>
        {area.staff.map((person) => (
          <PersonChip
            key={`${person.id}-${person.start}`}
            person={person}
            displayName={nameOf(person)}
            selected={selectedId === person.id}
            onPointerDown={onPointerDown}
            drag={{ kind: "placed", place: { type: "area-staff", areaId: area.id }, start: person.start, end: person.end }}
            extra={shortLabel(person, count, times)}
          />
        ))}
      </div>
    </article>
  );
}
