"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ApiError, api } from "@/lib/client";
import { addIsoDays, formatJaDate, formatJaTime, isIsoDate, todayTokyo, weekdayLabels, weekdayMon1 } from "@/lib/dates";
import { newId, personLabel } from "@/lib/people";
import {
  clone,
  locationLabel,
  movePerson,
  parseDropId,
  placedAttendance,
  removePersonEntirely,
  setAttendance,
  setStaffOnDuty,
  slotHasPlacements,
  slotsForDay,
  dailyWorkers,
  WORKER_LIMIT,
  workAssignments,
  attendanceWork,
  workConflict,
  printError,
  areaLabel,
  unplacedAttendance,
} from "@/lib/slot-ops";
import type { PersonRef, PersonRow, ScheduleData, Settings, SlotState, WorkArea } from "@/lib/types";
import { useLocation } from "./LocationProvider";
import { ConfirmDialog } from "./ConfirmDialog";
import { boundaries } from "@/lib/quarter";
import { SeatTimeDialog, type SeatEdit } from "./SeatTimeDialog";
import { FloorPlan } from "./FloorPlan";
import { PeoplePicker } from "./PeoplePicker";
import { usePointerAssign } from "./usePointerAssign";

type DayResponse = {
  date: string;
  version: number;
  sample: boolean;
  slots: Record<string, unknown>;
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
  const [picker, setPicker] = useState<null | "users" | "staff">(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [guestName, setGuestName] = useState("");
  const [staffName, setStaffName] = useState("");
  const [tick, setTick] = useState(0);
  const [undoCount, setUndoCount] = useState(0);
  const [schedule, setSchedule] = useState<ScheduleData>({ days: { "1": {}, "2": {}, "3": {}, "4": {}, "5": {} } });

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
  const undoRef = useRef<Record<string, SlotState>[]>([]);

  const slot = slotId ? slots[slotId] : undefined;
  const [edit, setEdit] = useState<SeatEdit | null>(null);
  const { bind, selected, ghost, overId, clear } = usePointerAssign((person, dropId) => {
    if (conflictRef.current) return;
    const id = slotIdRef.current;
    if (!id) return;
    const to = parseDropId(dropId);
    const current = slotsRef.current[id];
    if (!to || !current) return;
    const bookings = current.timed?.filter(r => r.id === person.id) ?? [];
    if (to.type === "seat" && (bookings.length || current.timed?.some(r => r.key === to.key))) {
      if (bookings.length === 1 && bookings[0].key !== to.key) {
        setEdit({ key: bookings[0].key, row: bookings[0], destination: to.key });
      } else if (!bookings.length && unplacedAttendance(current).some(p => p.id === person.id) &&
          current.timed!.filter(r => r.key === to.key).reduce((n,r) => n+r.end-r.start,0) <
            boundaries(settingsRef.current?.slots.find(s => s.id === id)?.label ?? "").length - 1) {
        setEdit({ key: to.key, personId: person.id });
      } else setNotice("変更したい席の名前または「時間」を押してください。");
      return;
    }
    if (bookings.length && to.type !== "tanto" && !window.confirm("この時間枠の座席予定をすべて外して移動しますか？")) return;
    const next = movePerson(current, person, to);
    if (next === current) return;
    replaceSlot(next, true);
  });

  function composeDay(stored: unknown, day: string, currentSettings: Settings) {
    const people = rosterRef.current
      .filter((person) => person.active && person.kind === "user")
      .map((person) => ({ id: person.id, name: person.name, number: person.number, kind: person.kind }));
    return slotsForDay(stored, currentSettings, scheduleRef.current, people, weekdayMon1(day));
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
        const nextSlots = composeDay(dayRes.slots, date, settingsRes.settings);
        setSettings(settingsRes.settings);
        settingsRef.current = settingsRes.settings;
        setRoster(rosterRes.people);
        setSchedule(scheduleRes.schedule);
        setSlots(nextSlots);
        slotsRef.current = nextSlots;
        setVersion(dayRes.version);
        versionRef.current = dayRes.version;
        setSampleDay(dayRes.sample);
        setSlotId((prev) => {
          if (prev && settingsRes.settings.slots.some((item) => item.id === prev)) return prev;
          const wanted = new URLSearchParams(window.location.search).get("slot");
          if (wanted && settingsRes.settings.slots.some((item) => item.id === wanted)) return wanted;
          return settingsRes.settings.slots[0]?.id ?? null;
        });
        undoRef.current = [];
        setUndoCount(0);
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
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (status !== "ready") return;
    const timer = setInterval(() => {
      if (dirtyRef.current || conflictRef.current || document.hidden || document.querySelector("dialog[open]")) return;
      const active = document.activeElement;
      if (active && ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)) return;
      const currentSettings = settingsRef.current;
      if (!currentSettings) return;
      void api<DayResponse>(`/api/days/${dateRef.current}`)
        .then((day) => {
          if (document.querySelector("dialog[open]") || dirtyRef.current || conflictRef.current || day.version === versionRef.current) return;
          const next = composeDay(day.slots, dateRef.current, currentSettings);
          setSlots(next);
          slotsRef.current = next;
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
      if (edit || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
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
    const ver = versionRef.current;
    const day = dateRef.current;
    const loc = editLocation.current;
    flushing.current = true;
    setSaveState("saving");
    try {
      const saved = await api<{ version: number }>(`/api/days/${day}?location=${encodeURIComponent(loc)}`, {
        method: "PUT",
        body: JSON.stringify({ slots: snapshot, version: ver, force }),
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
      if (error instanceof ApiError && error.status === 409) {
        setEdit(null);
        setConflict(true);
        conflictRef.current = true;
        setSaveState("error");
        return;
      }
      setSaveState("error");
      return;
    } finally {
      flushing.current = false;
    }
    if (dirtyRef.current && !conflictRef.current) void flush(false);
  }

  function replaceSlot(next: SlotState, recordUndo: boolean) {
    const id = slotIdRef.current;
    if (!id) return;
    const current = slotsRef.current;
    const updated = { ...current, [id]: next };
    const issue = workConflict(updated, id, current);
    if (issue) {
      setNotice(issue);
      return false;
    }
    if (recordUndo) {
      undoRef.current.push(clone(current));
      if (undoRef.current.length > 30) undoRef.current.shift();
      setUndoCount(undoRef.current.length);
    }
    setNotice(null);
    setSlots(updated);
    scheduleSave(updated);
    return true;
  }

  function undo() {
    const prev = undoRef.current.pop();
    setUndoCount(undoRef.current.length);
    if (!prev || conflictRef.current) return;
    const issue = workConflict(prev, undefined, slotsRef.current);
    if (issue) {
      setNotice(issue);
      return;
    }
    setSlots(prev);
    scheduleSave(prev);
  }

  function goDate(next: string) {
    void (async () => {
      await flush(false);
      const query = new URLSearchParams();
      query.set("date", next);
      if (slotIdRef.current) query.set("slot", slotIdRef.current);
      router.push(`/?${query.toString()}`);
    })();
  }

  function chooseSlot(id: string) {
    setSlotId(id);
    const query = new URLSearchParams(window.location.search);
    query.set("date", date);
    query.set("slot", id);
    router.replace(`/?${query.toString()}`, { scroll: false });
  }

  function askCopy(source: SlotState, label: string) {
    const id = slotIdRef.current;
    if (!id) return;
    const length = boundaries(settings?.slots.find(s => s.id === id)?.label ?? "").length - 1;
    if (source.timed?.some(row => row.end > length)) {
      setNotice("コピー先の枠に収まらない時間指定があります。");
      return;
    }
    const apply = () => {
      if (replaceSlot(clone(source), true)) setNotice(`${label} をコピーしました`);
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
    const next = composeDay(day.slots, date, settings);
    setSlots(next);
    slotsRef.current = next;
    setVersion(day.version);
    versionRef.current = day.version;
    setSampleDay(day.sample);
    dirtyRef.current = false;
    setConflict(false);
    conflictRef.current = false;
    undoRef.current = [];
    setUndoCount(0);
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

  if (status === "loading" || !settings || !slot || !slotId) {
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

  const users = roster.filter((person) => person.kind === "user" && person.active);
  const staff = roster.filter((person) => person.kind === "staff" && person.active);
  const unplaced = unplacedAttendance(slot).filter((person) => matches(person, filter));
  const placed = placedAttendance(slot);
  const slotIndex = settings.slots.findIndex((item) => item.id === slotId);
  const times = boundaries(settings.slots[slotIndex]?.label ?? "");
  const saveLabel =
    saveState === "saving" ? "保存中…" : saveState === "saved" ? `${savedAt} に保存しました` : saveState === "error" ? "保存できませんでした" : "変更すると保存されます";

  const total = dailyWorkers(slots);
  const other = workAssignments(slots, slotId);
  const here = workAssignments({ [slotId]: slot });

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
          <li>人がいる座席へ重ねると入れ替わります。出勤一覧へ戻すと配置が外れます。</li>
          <li>まだ保存していない時間の出勤は、その曜日のスケジュールが初期値です。職員の当番は前の時間から写ります。座席ごと写すには「前の時間をコピー」です。</li>
        </ul>
      </details>

      <div className="workspace">
        <div className="main-col">
          <p className="duty-line">
            <span>当番</span>
            {slot.staffOnDuty.length === 0 ? "未選択" : slot.staffOnDuty.map((person) => person.name).join("、")}
          </p>
          <div className="notes">
            {slot.notes.map((note) => (
              <label key={note.id} className="note-field">
                <input
                  className="note-label"
                  aria-label="メモ欄の名前"
                  value={note.label}
                  maxLength={30}
                  onChange={(event) =>
                    patchSlot((draft) => {
                      const found = draft.notes.find((item) => item.id === note.id);
                      if (found) found.label = event.target.value;
                    })
                  }
                />
                <input
                  value={note.value}
                  maxLength={200}
                  aria-label={note.label}
                  onChange={(event) =>
                    patchSlot((draft) => {
                      const found = draft.notes.find((item) => item.id === note.id);
                      if (found) found.value = event.target.value;
                    })
                  }
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="このメモ欄を削除"
                  onClick={() => patchSlot((draft) => {
                    draft.notes = draft.notes.filter((item) => item.id !== note.id);
                  }, true)}
                >
                  ×
                </button>
              </label>
            ))}
            <button
              type="button"
              className="btn small"
              onClick={() =>
                patchSlot((draft) => {
                  draft.notes.push({ id: newId("note"), label: "メモ", value: "" });
                }, true)
              }
            >
              メモ欄を追加
            </button>
          </div>

          {edit && !conflictRef.current && <SeatTimeDialog slot={slot} edit={edit} tables={settings.tables} times={times}
            close={() => setEdit(null)} save={next => { replaceSlot(next, true); setEdit(null); }} />}
          {times.length > 1 && <div className="seat-hint">15分単位で指定するには、席の「＋」「時間」または時刻付きの名前を押します。</div>}
          <div className="floor-scroll">
            <FloorPlan
              tables={settings.tables}
              slot={slot}
              times={times}
              onEdit={request => { clear(); if (!conflictRef.current) setEdit(request); }}
              overId={overId}
              selectedId={selected?.id ?? null}
              onPointerDown={bind}
            />
          </div>

          <div className="areas">
            {slot.areas.map((area, index) => (
              <AreaCard
                key={area.id}
                area={area}
                overId={overId}
                selectedId={selected?.id ?? null}
                onPointerDown={bind}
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
                    const from = draft.areas.findIndex((item) => item.id === area.id);
                    const to = from + dir;
                    if (from < 0 || to < 0 || to >= draft.areas.length) return;
                    const [item] = draft.areas.splice(from, 1);
                    draft.areas.splice(to, 0, item);
                  }, true)
                }
                onRemove={() => {
                  const run = () => {
                    patchSlot((draft) => {
                      const removed = draft.areas.find((item) => item.id === area.id);
                      draft.areas = draft.areas.filter((item) => item.id !== area.id);
                      if (!removed) return;
                      for (const person of removed.people) {
                        if (person.kind !== "staff" && !draft.attendance.some((item) => item.id === person.id)) {
                          draft.attendance.push(person);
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
                canDown={index < slot.areas.length - 1}
              />
            ))}
            <button
              type="button"
              className="btn add-area"
              onClick={() =>
                patchSlot((draft) => {
                  draft.areas.push({
                    id: newId("area"),
                    name: "新しい作業場所",
                    workType: "",
                    tanto: "",
                    people: [],
                    staff: [],
                  });
                }, true)
              }
            >
              作業場所を追加
            </button>
          </div>

          <div className="bins">
            <section className={overId === "consult" ? "bin over" : "bin"} data-drop="consult">
              <h3>相談</h3>
              <div className="chip-row">
                {slot.consultation.map((person) => (
                  <PersonChip key={person.id} person={person} selected={selected?.id === person.id} onPointerDown={bind} />
                ))}
                {slot.consultation.length === 0 && <span className="muted">ここにドロップ</span>}
              </div>
            </section>
            <section className={overId === "absent" ? "bin absent over" : "bin absent"} data-drop="absent">
              <h3>欠席</h3>
              <div className="chip-row">
                {slot.absent.map((person) => (
                  <PersonChip key={person.id} person={person} selected={selected?.id === person.id} onPointerDown={bind} />
                ))}
                {slot.absent.length === 0 && <span className="muted">ここにドロップ</span>}
              </div>
            </section>
          </div>

          <label className="memo">
            特別事項メモ
            <textarea
              value={slot.memo}
              maxLength={2000}
              rows={3}
              onChange={(event) => patchSlot((draft) => {
                draft.memo = event.target.value;
              })}
            />
          </label>
        </div>

        <aside className="dock">
          <div className={`daily-workers${total > WORKER_LIMIT ? " exceeded" : total === WORKER_LIMIT ? " full" : ""}`}
            role="status" aria-atomic="true">
            <div>当日就労人数
              <small>{total > WORKER_LIMIT ? `印刷NG・上限${WORKER_LIMIT}人` : total === WORKER_LIMIT ? "上限到達・印刷可" : "全時間帯の実人数"}</small>
            </div>
            <strong>{total}<span>人</span></strong>
          </div>
          <section className={overId === "pool" ? "dock-block over" : "dock-block"} data-drop="pool">
            <div className="dock-head">
              <h2>出勤</h2>
              <button type="button" className="btn small primary" onClick={() => setPicker("users")}>
                出勤を選ぶ
              </button>
            </div>
            <p className="muted">
              未配置 {unplacedAttendance(slot).length} / 出勤 {slot.attendance.length}
            </p>
            {weekdayMon1(date) && (
              <p className="muted">初期の出勤は{weekdayLabels[String(weekdayMon1(date))]}曜の予定です。変えた人数は、この日だけに残ります。</p>
            )}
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
                  selected={selected?.id === person.id}
                  onPointerDown={bind}
                  onRemove={
                    person.kind === "guest"
                      ? () => replaceSlot(removePersonEntirely(slot, person.id), true)
                      : undefined
                  }
                  removeLabel="削除"
                />
              ))}
              {unplaced.length === 0 && <p className="muted">未配置の人はいません。出勤を選ぶか、配置済みの人を戻してください。</p>}
            </div>
            <h3>配置済み</h3>
            <div className="chip-col">
              {placed.map((person) => (
                <PersonChip
                  {...attendanceWork(here, other, person.id)}
                  key={person.id}
                  person={person}
                  selected={selected?.id === person.id}
                  onPointerDown={bind}
                  extra={locationLabel(slot, person.id, settings.tables, times)}
                  onRemove={() => {
                    if (!slot.timed?.some(r => r.id === person.id) || window.confirm("この時間枠のこの人の座席予定をすべて外しますか？")) {
                      replaceSlot(movePerson(slot, person, { type: "pool" }), true);
                    }
                  }}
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
                  selected={selected?.id === person.id}
                  onPointerDown={bind}
                  extra={locationLabel(slot, person.id, settings.tables, times)}
                  onRemove={
                    person.id.startsWith("once")
                      ? () => replaceSlot(removePersonEntirely(slot, person.id), true)
                      : undefined
                  }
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
        <p className="armed-hint">「{personLabel(selected)}」の配置先をタップしてください。同じ名前をもう一度押すと解除します。</p>
      )}
      {ghost && (
        <div className="ghost" style={{ left: ghost.x, top: ghost.y }}>
          {personLabel(ghost.person)}
        </div>
      )}
      {picker === "users" && (
        <PeoplePicker
          title="出勤する利用者"
          note="チェックを外すと、その人の座席や作業場所も外れます。欠席の人は一覧に戻ります。"
          people={[
            ...users.map(rowToRef),
            ...slot.attendance.filter((person) => person.kind === "guest"),
            ...slot.absent,
          ]}
          selectedIds={slot.attendance.map((person) => person.id)}
          onClose={() => setPicker(null)}
          onApply={(people) => {
            replaceSlot(setAttendance(slot, people), true);
            setPicker(null);
          }}
        />
      )}
      {picker === "staff" && (
        <PeoplePicker
          title="この時間の職員"
          people={[
            ...staff.map(rowToRef),
            ...slot.staffOnDuty.filter((person) => !staff.some((item) => item.id === person.id)),
          ]}
          selectedIds={slot.staffOnDuty.map((person) => person.id)}
          onClose={() => setPicker(null)}
          onApply={(people) => {
            replaceSlot(setStaffOnDuty(slot, people), true);
            setPicker(null);
          }}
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

function rowToRef(person: PersonRow): PersonRef {
  return { id: person.id, name: person.name, number: person.number, kind: person.kind };
}

function matches(person: PersonRef, query: string): boolean {
  const q = query.trim();
  if (!q) return true;
  return personLabel(person).includes(q);
}

function PersonChip({
  workType,
  mixed,
  otherType,
  person,
  selected,
  extra,
  onPointerDown,
  onRemove,
  removeLabel = "外す",
}: {
  person: PersonRef;
  selected: boolean;
  extra?: string;
  workType?: WorkArea["workType"];
  otherType?: WorkArea["workType"];
  mixed?: boolean;
  onPointerDown: (event: React.PointerEvent, person: PersonRef | null) => void;
  onRemove?: () => void;
  removeLabel?: string;
}) {
  const className = ["chip", person.kind === "staff" ? "staff" : "", person.kind === "guest" ? "guest" : "", selected ? "selected" : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={className} data-work-type={workType} data-other-type={otherType}
      data-person-id={person.id} onPointerDown={(event) => onPointerDown(event, person)}>
      <span className="chip-name">{personLabel(person)}</span>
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

function AreaCard({
  area,
  overId,
  selectedId,
  canUp,
  canDown,
  onPointerDown,
  onChange,
  onMove,
  onRemove,
}: {
  area: WorkArea;
  overId: string | null;
  selectedId: string | null;
  canUp: boolean;
  canDown: boolean;
  onPointerDown: (event: React.PointerEvent, person: PersonRef | null) => void;
  onChange: (patch: Partial<Pick<WorkArea, "name" | "tanto" | "workType">>) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const peopleId = `area-people:${area.id}`;
  const staffId = `area-staff:${area.id}`;
  const tantoId = `tanto:${area.id}`;
  return (
    <article className="area-card">
      <div className="company-fields">
        <label>就労先企業
          <input className="text" value={area.name} maxLength={40}
            onChange={(event) => onChange({ name: event.target.value })} />
        </label>
        <label>就労種別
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
      <div className={overId === peopleId ? "people-zone over" : "people-zone"} data-drop={peopleId}>
        {area.people.map((person) => (
          <PersonChip key={person.id} person={person} workType={person.kind === "staff" ? undefined : area.workType}
            selected={selectedId === person.id} onPointerDown={onPointerDown} />
        ))}
        {area.people.length === 0 && <span className="muted">利用者をドロップ</span>}
      </div>
      <div className={overId === staffId ? "staff-zone over" : "staff-zone"} data-drop={staffId}>
        <span className="zone-label">職員</span>
        {area.staff.map((person) => (
          <PersonChip key={person.id} person={person} selected={selectedId === person.id} onPointerDown={onPointerDown} />
        ))}
      </div>
    </article>
  );
}
