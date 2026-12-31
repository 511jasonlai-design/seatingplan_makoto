"use client";

import { useEffect, useState } from "react";
import { ApiError, api } from "@/lib/client";
import { weekdayLabels } from "@/lib/dates";
import type { PersonRef, PersonRow, ScheduleData, Settings } from "@/lib/types";
import { useLocation } from "./LocationProvider";
import { PeoplePicker } from "./PeoplePicker";

type Cell = { weekday: string; slotId: string; label: string };

export function StaffWeekSchedule() {
  const { id: locationId, name: locationName, ready } = useLocation();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [people, setPeople] = useState<PersonRef[]>([]);
  const [schedule, setSchedule] = useState<ScheduleData>({ days: { "1": {}, "2": {}, "3": {}, "4": {}, "5": {} } });
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");
  const [cell, setCell] = useState<Cell | null>(null);

  useEffect(() => {
    if (!ready) return;
    let cancel = false;
    setStatus("loading");
    void Promise.all([
      api<{ settings: Settings }>("/api/settings"),
      api<{ people: PersonRow[] }>("/api/roster"),
      api<{ schedule: ScheduleData }>("/api/staff-schedule"),
    ])
      .then(([settingsRes, rosterRes, scheduleRes]) => {
        if (cancel) return;
        setSettings(settingsRes.settings);
        setPeople(
          rosterRes.people
            .filter((person) => person.kind === "staff" && person.active)
            .map((person) => ({ id: person.id, name: person.name, number: person.number, kind: "staff" })),
        );
        setSchedule(scheduleRes.schedule);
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
  }, [locationId, ready]);

  async function save(next: ScheduleData) {
    const saved = await api<{ schedule: ScheduleData }>("/api/staff-schedule", {
      method: "PUT",
      body: JSON.stringify({ schedule: next }),
    });
    setSchedule(saved.schedule);
    setMessage("職員の曜日別勤務を保存しました");
  }

  if (status === "loading" || !settings) {
    if (status === "error") return <p className="error-box">{message}</p>;
    return <p className="loading">読み込んでいます…</p>;
  }

  const selected = cell ? schedule.days[cell.weekday]?.[cell.slotId] ?? [] : [];

  return (
    <section className="panel staff-schedule-panel">
      <h2>職員の曜日別スケジュール</h2>
      <p className="muted">
        {locationName}で、曜日と時間ごとに勤務する職員を決めます。マスを押すと、その曜日・時間に入る職員を選べます。取り込んだ勤務時間から初期表示し、開始・終了が空欄の出勤日はその曜日の全時間帯に入ります。休みと未登録の曜日は入りません。
      </p>
      {message && <p className="notice">{message}</p>}
      <div className="schedule-wrap">
        <table className="schedule-table">
          <thead>
            <tr>
              <th>曜日</th>
              {settings.slots.map((slot) => (
                <th key={slot.id}>{slot.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {["1", "2", "3", "4", "5"].map((weekday) => (
              <tr key={weekday}>
                <th>{weekdayLabels[weekday]}</th>
                {settings.slots.map((slot) => {
                  const count = schedule.days[weekday]?.[slot.id]?.length ?? 0;
                  return (
                    <td key={slot.id}>
                      <button
                        type="button"
                        className="btn small"
                        aria-label={`${weekdayLabels[weekday]}曜 ${slot.label} 職員 ${count}人`}
                        onClick={() => setCell({ weekday, slotId: slot.id, label: slot.label })}
                      >
                        {count > 0 ? `${count}人` : "未設定"}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cell && (
        <PeoplePicker
          title={`${weekdayLabels[cell.weekday]}曜 ${cell.label} 職員`}
          people={people}
          selectedIds={selected}
          note="この曜日・この時間に勤務する職員を選びます。"
          onClose={() => setCell(null)}
          onApply={(picked) => {
            const next: ScheduleData = {
              days: {
                ...schedule.days,
                [cell.weekday]: {
                  ...schedule.days[cell.weekday],
                  [cell.slotId]: picked.map((person) => person.id),
                },
              },
            };
            setCell(null);
            void save(next).catch((error: unknown) => {
              setMessage(error instanceof ApiError ? error.message : "保存できませんでした");
            });
          }}
        />
      )}
      {people.length === 0 && <p className="muted">先に職員を登録してください。</p>}
    </section>
  );
}
