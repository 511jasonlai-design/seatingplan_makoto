"use client";

import { useEffect, useState } from "react";
import { ApiError, api } from "@/lib/client";
import { personLabel, sortPeople } from "@/lib/people";
import {
  DUTY_STATUS_OPTIONS,
  DUTY_WEEKDAYS,
  dutyDayLabel,
  emptyWeekDuty,
  hasRecordedDuty,
  weekdayDutyLabel,
  type StaffWeekDuty,
} from "@/lib/staff-duty";
import type { PersonRow } from "@/lib/types";
import { useLocation } from "./LocationProvider";
import { SheetImport } from "./SheetImport";
import { StaffWeekSchedule } from "./StaffWeekSchedule";
import { WeekSchedule } from "./WeekSchedule";

type Kind = "user" | "staff";

export function RosterApp() {
  const { id: locationId, name: locationName, ready } = useLocation();
  const [people, setPeople] = useState<PersonRow[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");
  const [tab, setTab] = useState<"list" | "week" | "import">("list");

  async function reload() {
    const res = await api<{ people: PersonRow[] }>("/api/roster");
    setPeople(res.people);
  }

  useEffect(() => {
    if (!ready) return;
    let cancel = false;
    setStatus("loading");
    void api<{ people: PersonRow[] }>("/api/roster")
      .then((res) => {
        if (cancel) return;
        setPeople(res.people);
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

  if (status === "loading") return <p className="loading">読み込んでいます…</p>;
  if (status === "error") return <p className="error-box">{message}</p>;

  return (
    <div className="page roster-page">
      <h1>名簿</h1>
      <p className="lead">
        {locationName}の利用者は番号と氏名、職員は氏名で管理します。曜日ごとの出勤と勤務は「曜日別スケジュール」で、利用者と職員をそれぞれ時間帯の表から選びます。職員の勤務状況と開始・終了は取り込みと編集でも残せます。勤務が未登録でも、これまでの職員名簿はそのまま使えます。無効にした人は新しい出勤選択に出ません。過去の配置に残っている名前はそのままです。
      </p>
      <div className="subtabs" role="tablist" aria-label="名簿の画面">
        <button type="button" className={tab === "list" ? "subtab active" : "subtab"} onClick={() => setTab("list")}>
          名簿
        </button>
        <button type="button" className={tab === "week" ? "subtab active" : "subtab"} onClick={() => setTab("week")}>
          曜日別スケジュール
        </button>
        <button type="button" className={tab === "import" ? "subtab active" : "subtab"} onClick={() => setTab("import")}>
          取り込み
        </button>
      </div>
      {tab === "week" && (
        <>
          <WeekSchedule />
          <StaffWeekSchedule />
        </>
      )}
      {tab === "import" && (
        <SheetImport
          onImported={(note) => {
            void reload().then(() => {
              setMessage(note);
              setTab("list");
            });
          }}
        />
      )}
      {tab === "list" && (
        <>
          {message && <p className="notice">{message}</p>}
          <div className="roster-grid">
            <RosterColumn
              kind="user"
              title="利用者"
              people={people.filter((person) => person.kind === "user")}
              onMessage={setMessage}
              onChange={setPeople}
            />
            <RosterColumn
              kind="staff"
              title="職員"
              people={people.filter((person) => person.kind === "staff")}
              onMessage={setMessage}
              onChange={setPeople}
            />
          </div>
        </>
      )}
    </div>
  );
}

function RosterColumn({
  kind,
  title,
  people,
  onMessage,
  onChange,
}: {
  kind: Kind;
  title: string;
  people: PersonRow[];
  onMessage: (message: string) => void;
  onChange: (people: PersonRow[]) => void;
}) {
  const [name, setName] = useState("");
  const [number, setNumber] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftNumber, setDraftNumber] = useState("");
  const [draftDuty, setDraftDuty] = useState<StaffWeekDuty>(emptyWeekDuty());
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"append" | "replace">("append");
  const active = sortPeople(people.filter((person) => person.active));
  const inactive = sortPeople(people.filter((person) => !person.active));

  async function refresh(note: string) {
    const res = await api<{ people: PersonRow[] }>("/api/roster");
    onChange(res.people);
    onMessage(note);
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    try {
      const created = await api<{ warning?: string }>("/api/roster", {
        method: "POST",
        body: JSON.stringify({
          kind,
          name,
          number: kind === "user" ? number : null,
        }),
      });
      setName("");
      setNumber("");
      await refresh(created.warning ?? `${title}を追加しました`);
    } catch (error) {
      onMessage(error instanceof ApiError ? error.message : "追加できませんでした");
    }
  }

  async function save(id: string) {
    try {
      const updated = await api<{ warning?: string }>(`/api/roster/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: draftName,
          number: kind === "user" ? draftNumber || null : null,
          duty: kind === "staff" ? draftDuty : undefined,
        }),
      });
      setEditing(null);
      await refresh(updated.warning ?? "保存しました");
    } catch (error) {
      onMessage(error instanceof ApiError ? error.message : "保存できませんでした");
    }
  }

  async function setActive(id: string, active: boolean) {
    try {
      await api(`/api/roster/${id}`, { method: "PATCH", body: JSON.stringify({ active }) });
      await refresh(active ? "有効に戻しました" : "無効にしました");
    } catch (error) {
      onMessage(error instanceof ApiError ? error.message : "更新できませんでした");
    }
  }

  async function importList() {
    try {
      const result = await api<{ inserted: number; updated: number; deactivated: number; warnings: string[] }>(
        "/api/roster/import",
        { method: "POST", body: JSON.stringify({ kind, mode, text }) },
      );
      const summary = `追加 ${result.inserted}、更新 ${result.updated}、無効化 ${result.deactivated}`;
      const extra = result.warnings.length ? `（${result.warnings.slice(0, 3).join(" / ")}）` : "";
      setText("");
      await refresh(`${summary}${extra}`);
    } catch (error) {
      onMessage(error instanceof ApiError ? error.message : "取り込めませんでした");
    }
  }

  return (
    <section className="panel">
      <h2>{title}</h2>
      <form className="add-form" onSubmit={(event) => void add(event)}>
        {kind === "user" && (
          <input
            value={number}
            onChange={(event) => setNumber(event.target.value)}
            inputMode="numeric"
            placeholder="番号"
            aria-label="番号"
            className="num"
          />
        )}
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="氏名"
          aria-label="氏名"
          maxLength={40}
          autoComplete="off"
          required
        />
        <button type="submit" className="btn primary">
          追加
        </button>
      </form>
      <ul className="person-list">
        {active.map((person) => (
          <li key={person.id}>
            {editing === person.id ? (
              <form
                className={kind === "staff" ? "edit-form staff-edit" : "edit-form"}
                onSubmit={(event) => {
                  event.preventDefault();
                  void save(person.id);
                }}
              >
                {kind === "user" && (
                  <input
                    value={draftNumber}
                    onChange={(event) => setDraftNumber(event.target.value)}
                    aria-label="番号"
                    className="num"
                  />
                )}
                <input value={draftName} onChange={(event) => setDraftName(event.target.value)} aria-label="氏名" maxLength={40} />
                {kind === "staff" && <StaffDutyEditor duty={draftDuty} onChange={setDraftDuty} />}
                <button type="submit" className="btn small primary">
                  保存
                </button>
                <button type="button" className="btn small" onClick={() => setEditing(null)}>
                  取消
                </button>
              </form>
            ) : (
              <div className={kind === "staff" ? "person-row staff-person" : "person-row"}>
                <span>
                  {personLabel(person)}
                  {person.sample && <em className="tag">見本</em>}
                  {kind === "staff" && <StaffDutySummary duty={person.duty} />}
                </span>
                <span className="row-actions">
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => {
                      setEditing(person.id);
                      setDraftName(person.name);
                      setDraftNumber(person.number == null ? "" : String(person.number));
                      setDraftDuty(person.duty ?? emptyWeekDuty());
                    }}
                  >
                    編集
                  </button>
                  <button type="button" className="btn small" onClick={() => void setActive(person.id, false)}>
                    無効
                  </button>
                </span>
              </div>
            )}
          </li>
        ))}
        {active.length === 0 && <li className="muted">有効な{title}はいません。</li>}
      </ul>
      {inactive.length > 0 && (
        <details>
          <summary>無効な人（{inactive.length}）</summary>
          <ul className="person-list">
            {inactive.map((person) => (
              <li key={person.id} className="person-row">
                <span>{personLabel(person)}</span>
                <button type="button" className="btn small" onClick={() => void setActive(person.id, true)}>
                  戻す
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {kind === "staff" && (
        <p className="muted">曜日と時間ごとの勤務は「曜日別スケジュール」の職員の表で選びます。「編集」では勤務状況と開始・終了を残せます。開始・終了が空欄の出勤日は、その曜日の全時間帯に入ります。</p>
      )}
      <details className="import-box">
        <summary>一覧を貼り付けて取り込む</summary>
        <p className="muted">1行に1人。利用者は「1 山田 太郎」のように番号を先頭に付けられます。職員は氏名だけでも取り込めます。</p>
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={8}
          placeholder={kind === "user" ? "1 山田 太郎\n2 佐藤 花子" : "青木 直樹\n石川 真由"}
        />
        <label className="check-row">
          <input type="radio" checked={mode === "append"} onChange={() => setMode("append")} />
          追加・更新
        </label>
        <label className="check-row">
          <input type="radio" checked={mode === "replace"} onChange={() => setMode("replace")} />
          この一覧で置き換え（載っていない人は無効）
        </label>
        <button type="button" className="btn primary" onClick={() => void importList()} disabled={!text.trim()}>
          取り込む
        </button>
      </details>
    </section>
  );
}

function StaffDutySummary({ duty }: { duty?: StaffWeekDuty }) {
  if (!hasRecordedDuty(duty)) return <em className="duty-summary muted">勤務時間は未登録</em>;
  return (
    <em className="duty-summary">
      {DUTY_WEEKDAYS.map((weekday) => `${weekdayDutyLabel(weekday)} ${dutyDayLabel((duty ?? emptyWeekDuty())[weekday])}`).join("　")}
    </em>
  );
}

function StaffDutyEditor({ duty, onChange }: { duty: StaffWeekDuty; onChange: (duty: StaffWeekDuty) => void }) {
  return (
    <div className="duty-edit">
      <table className="duty-table">
        <thead>
          <tr>
            <th>曜日</th>
            <th>勤務状況</th>
            <th>開始</th>
            <th>終了</th>
          </tr>
        </thead>
        <tbody>
          {DUTY_WEEKDAYS.map((weekday) => {
            const day = duty[weekday];
            const options = DUTY_STATUS_OPTIONS.includes(day.status as (typeof DUTY_STATUS_OPTIONS)[number])
              ? DUTY_STATUS_OPTIONS
              : day.status
                ? [...DUTY_STATUS_OPTIONS, day.status]
                : DUTY_STATUS_OPTIONS;
            return (
              <tr key={weekday}>
                <th>{weekdayDutyLabel(weekday)}</th>
                <td>
                  <input
                    list={`duty-status-${weekday}`}
                    value={day.status}
                    aria-label={`${weekdayDutyLabel(weekday)}の勤務状況`}
                    maxLength={40}
                    onChange={(event) =>
                      onChange({ ...duty, [weekday]: { ...day, status: event.target.value } })
                    }
                  />
                  <datalist id={`duty-status-${weekday}`}>
                    {options.map((status) => (
                      <option key={status} value={status} />
                    ))}
                  </datalist>
                </td>
                <td>
                  <input
                    type="time"
                    value={day.start}
                    aria-label={`${weekdayDutyLabel(weekday)}の開始`}
                    onChange={(event) =>
                      onChange({ ...duty, [weekday]: { ...day, start: event.target.value } })
                    }
                  />
                </td>
                <td>
                  <input
                    type="time"
                    value={day.end}
                    aria-label={`${weekdayDutyLabel(weekday)}の終了`}
                    onChange={(event) =>
                      onChange({ ...duty, [weekday]: { ...day, end: event.target.value } })
                    }
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
