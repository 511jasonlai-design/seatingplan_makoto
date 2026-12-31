"use client";

import { useEffect, useState } from "react";
import { ApiError, api } from "@/lib/client";
import { weekdayLabels } from "@/lib/dates";
import type { PersonRef, PersonRow, ScheduleData, Settings } from "@/lib/types";
import { useLocation } from "./LocationProvider";
import { PeoplePicker } from "./PeoplePicker";

type Cell = { weekday: string; slotId: string; label: string };

export function WeekSchedule() {
  const { id: locationId, name: locationName, ready } = useLocation();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [people, setPeople] = useState<PersonRef[]>([]);
  const [schedule, setSchedule] = useState<ScheduleData>({ days: { "1": {}, "2": {}, "3": {}, "4": {}, "5": {} } });
  const [version, setVersion] = useState(0);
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
      api<{ schedule: ScheduleData; version: number }>("/api/schedule"),
    ])
      .then(([settingsRes, rosterRes, scheduleRes]) => {
        if (cancel) return;
        setSettings(settingsRes.settings);
        setPeople(
          rosterRes.people
            .filter((person) => person.kind === "user" && person.active)
            .map((person) => ({ id: person.id, name: person.name, number: person.number, kind: "user" })),
        );
        setSchedule(scheduleRes.schedule);
        setVersion(scheduleRes.version);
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

  async function save(next: ScheduleData, nextVersion = version) {
    const saved = await api<{ version: number }>("/api/schedule", {
      method: "PUT",
      body: JSON.stringify({ schedule: next, version: nextVersion }),
    });
    setSchedule(next);
    setVersion(saved.version);
    setMessage("曜日別の出勤を保存しました");
  }

  if (status === "loading" || !settings) {
    if (status === "error") return <p className="error-box">{message}</p>;
    return <p className="loading">読み込んでいます…</p>;
  }

  const selected = cell ? schedule.days[cell.weekday]?.[cell.slotId] ?? [] : [];

  return (
    <section className="panel">
      <h2>利用者の曜日別スケジュール</h2>
      <p className="muted">
        {locationName}で、曜日と時間ごとに出勤する利用者を決めます。配置画面で、まだ保存していない日はこの予定が初期の出勤になります。土日と15:00-15:30は、ここで空なら手で選びます。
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
                        aria-label={`${weekdayLabels[weekday]}曜 ${slot.label} ${count}人`}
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
          title={`${weekdayLabels[cell.weekday]}曜 ${cell.label}`}
          people={people}
          selectedIds={selected}
          note="この曜日・この時間に出勤する人を選びます。"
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
      {people.length === 0 && <p className="muted">先に利用者を登録してください。</p>}
    </section>
  );
}
