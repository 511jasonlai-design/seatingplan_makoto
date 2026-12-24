"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError, api } from "@/lib/client";
import { formatJaDate, isIsoDate, todayTokyo, weekdayMon1 } from "@/lib/dates";
import { personLabel } from "@/lib/people";
import { areaLabel, dailyWorkers, printError, slotsForDay } from "@/lib/slot-ops";
import { resolveDailyDuties, type DailyDuties } from "@/lib/daily-duties";
import { DUTY_ROLES, emptyDuties } from "@/lib/duties";
import { displayNoteLabel, hydrateSlotsNotes, noteDisplayText, noteHasContent } from "@/lib/note-text";
import { regularAreas, specialAreasOf } from "@/lib/special-areas";
import { applyTemporaryToSlots, scheduledUserIds, temporaryPeople } from "@/lib/temporary";
import type { PersonRow, ScheduleData, Settings, SlotState } from "@/lib/types";
import { printSlotPages } from "@/lib/drop-target";
import { slotTimes } from "@/lib/quarter";
import { summarizeSeatWorks, workMark } from "@/lib/seat-work";
import { FloorPlan } from "./FloorPlan";
import { useLocation } from "./LocationProvider";

export function PrintApp() {
  const params = useSearchParams();
  const dateParam = params.get("date") ?? "";
  const date = isIsoDate(dateParam) ? dateParam : todayTokyo();
  const { id: locationId, name: locationName, ready } = useLocation();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [slots, setSlots] = useState<Record<string, SlotState>>({});
  const [daily, setDaily] = useState<DailyDuties | null>(null);
  const [sample, setSample] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!ready) return;
    let cancel = false;
    setStatus("loading");
    void Promise.all([
      api<{ settings: Settings }>("/api/settings"),
      api<{ slots: Record<string, unknown>; sample: boolean; version: number; dailyDuties?: DailyDuties; temporary?: string[] }>(`/api/days/${date}`),
      api<{ people: PersonRow[] }>("/api/roster"),
      api<{ schedule: ScheduleData }>("/api/schedule"),
    ])
      .then(([settingsRes, dayRes, rosterRes, scheduleRes]) => {
        if (cancel) return;
        const people = rosterRes.people
          .filter((person) => person.active && person.kind === "user")
          .map((person) => ({ id: person.id, name: person.name, number: person.number, kind: person.kind }));
        setSettings(settingsRes.settings);
        const weekday = weekdayMon1(date);
        const next = slotsForDay(dayRes.slots, settingsRes.settings, scheduleRes.schedule, people, weekday);
        const staffPeople = rosterRes.people
          .filter((person) => person.kind === "staff")
          .map((person) => ({ id: person.id, name: person.name, number: person.number, kind: person.kind }));
        setSlots(
          applyTemporaryToSlots(
            hydrateSlotsNotes(next, staffPeople),
            temporaryPeople(dayRes.temporary ?? [], people, scheduledUserIds(scheduleRes.schedule, weekday)),
          ),
        );
        setDaily(resolveDailyDuties(dayRes, settingsRes.settings, rosterRes.people));
        setSample(dayRes.sample);
        setStatus("ready");
      })
      .catch((error: unknown) => {
        if (cancel) return;
        setMessage(error instanceof ApiError ? error.message : "読み込めませんでした");
        setStatus("error");
      });
    return () => {
      cancel = true;
    };
  }, [date, locationId, ready]);

  if (status === "loading" || !settings || !daily) {
    if (status === "error") return <p className="error-box">{message}</p>;
    return <p className="loading">読み込んでいます…</p>;
  }

  const total = dailyWorkers(slots);
  const error = printError(total);
  if (error) return <div className="panel">
    <p role="alert" className="error-box">{error}</p>
    <Link href={`/?date=${date}`} className="btn">配置に戻る</Link>
  </div>;
  return (
    <div className="print-page">
      <div className="no-print print-tools">
        <Link href={`/?date=${date}`} className="btn">
          配置に戻る
        </Link>
        <button type="button" className="btn primary" onClick={() => window.print()}>
          印刷する
        </button>
        <span className="muted">A4縦・2ページ。ブラウザの印刷で余白を「なし」か「最小」にすると紙面に近くなります。</span>
      </div>
      {printSlotPages(settings.slots).map((pageSlots, pageIndex) => (
        <article key={pageIndex} className="print-sheet">
          <header className="print-head">
            <h1>{settings.facilityName}</h1>
            <p>{locationName} {formatJaDate(date)}</p>
            <div className="print-daily">
              <span>支援担当　{daily.support.name}</span>
              <span>鍵当番　{daily.key.name}</span>
            </div>
            <strong>施設外就労（当日）{total}人</strong>
            {sample && <strong className="sample-mark">見本</strong>}
          </header>
          {pageSlots.map((item) => {
            const slot = slots[item.id];
            if (!slot) return null;
            const notes = slot.notes.filter((note) => noteHasContent(note));
            return (
              <section key={item.id} className="print-slot">
                <div className="print-slot-head">
                  <strong>{item.label}</strong>
                  <span>職員: {slot.staffOnDuty.map((person) => person.name).join("、") || "—"}</span>
                  <span className="print-duties">
                    {DUTY_ROLES.map((role) => {
                      const people = (slot.duties ?? emptyDuties())[role.id];
                      return (
                        <span key={role.id}>
                          {role.label}: {people.map((person) => person.name).join("、") || "—"}
                        </span>
                      );
                    })}
                    {notes.map((note) => (
                      <span key={note.id}>
                        {displayNoteLabel(note.label)}: {noteDisplayText(note)}
                      </span>
                    ))}
                  </span>
                </div>
                <FloorPlan
                  tables={settings.tables}
                  seats={slot.seats}
                  times={slotTimes(item.label)}
                  mode="print"
                  works={settings.works}
                  seatWorks={slot.seatWorks ?? {}}
                />
                <PrintSeatWorks settings={settings} slot={slot} />
                <div className="print-areas">
                  {regularAreas(slot.areas).map((area) => (
                    <div key={area.id} className="print-area">
                      <b>{areaLabel(area)}</b>
                      {area.tanto && <span>担当 {area.tanto}</span>}
                      <span>{area.people.map((person) => personLabel(person)).join("、")}</span>
                      {area.staff.length > 0 && <span>職員 {area.staff.map((person) => person.name).join("、")}</span>}
                    </div>
                  ))}
                </div>
                <div className="print-special">
                  {specialAreasOf(slot.areas).map((area) => {
                    const times = slotTimes(item.label);
                    const rows = [...area.people, ...area.staff];
                    const start = rows.length ? Math.min(...rows.map((person) => person.start)) : 0;
                    const end = rows.length ? Math.max(...rows.map((person) => person.end)) : slot.quarterCount;
                    const activityTime = times[start] && times[end] ? `${times[start]}〜${times[end]}` : "";
                    const personTime = (person: { name: string; number: number | null; start: number; end: number }) => {
                      const span = times[person.start] && times[person.end] ? ` ${times[person.start]}〜${times[person.end]}` : "";
                      return `${personLabel(person)}${span}`;
                    };
                    return (
                      <div key={area.id} className={`print-area print-special-box print-${area.id}`}>
                        <b>{area.name}</b>
                        {activityTime && <span>{activityTime}</span>}
                        {area.id !== "area-meeting" && area.tanto && <span>担当 {area.tanto}</span>}
                        <span>{area.people.map((person) => personTime(person)).join("、")}</span>
                        {area.staff.length > 0 && <span>職員 {area.staff.map((person) => personTime(person)).join("、")}</span>}
                      </div>
                    );
                  })}
                </div>
                <div className="print-foot">
                  {slot.memo.trim() && <span>メモ: {slot.memo}</span>}
                </div>
              </section>
            );
          })}
        </article>
      ))}
    </div>
  );
}

function PrintSeatWorks({ settings, slot }: { settings: Settings; slot: SlotState }) {
  const summary = summarizeSeatWorks(settings.tables, slot.seatWorks, settings.works ?? []);
  if (summary.assigned === 0) return null;
  return (
    <div className="print-seat-works">
      <b>座席の作業</b>
      {summary.rows.map((row) => {
        const mark = workMark(settings.works ?? [], row.workId);
        return (
          <span key={row.workId}>
            {mark?.symbol} {row.name} {row.label} {row.count}席
          </span>
        );
      })}
      {summary.unset.count > 0 && (
        <span>
          — 未設定 {summary.unset.label} {summary.unset.count}席
        </span>
      )}
    </div>
  );
}
