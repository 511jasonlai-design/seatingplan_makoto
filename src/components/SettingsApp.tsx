"use client";

import { useEffect, useState } from "react";
import { ApiError, api } from "@/lib/client";
import { AccountPanel } from "./AccountPanel";
import { useLocation } from "./LocationProvider";
import { defaultSettings } from "@/lib/defaults";
import { isSpecialAreaId, SPECIAL_AREAS } from "@/lib/special-areas";
import { newId } from "@/lib/people";
import { isDailyLabel } from "@/lib/daily-duties";
import type { PersonRow, Settings, TableConfig, TableZone } from "@/lib/types";
import { workMark } from "@/lib/seat-work";

type TableDraft = Omit<TableConfig, "seats"> & { seatText: string };

const zoneLabel: Record<TableZone, string> = {
  left: "左側",
  top: "上の列",
  bottom: "下の列",
  extra: "下段",
};

export function SettingsApp() {
  const { id: locationId, name: locationName, ready } = useLocation();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [staff, setStaff] = useState<PersonRow[]>([]);
  const [tables, setTables] = useState<TableDraft[]>([]);
  const [version, setVersion] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!ready) return;
    let cancel = false;
    setStatus("loading");
    void Promise.all([
      api<{ settings: Settings; version: number }>("/api/settings"),
      api<{ people: PersonRow[] }>("/api/roster"),
    ])
      .then(([res, roster]) => {
        if (cancel) return;
        setStaff(roster.people.filter((p) => p.active && p.kind === "staff"));
        setSettings(res.settings);
        setTables(res.settings.tables.map((table) => ({ ...table, seatText: table.seats.join(", ") })));
        setVersion(res.version);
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

  if (status === "loading" || !settings) {
    if (status === "error") return <p className="error-box">{message}</p>;
    return <p className="loading">読み込んでいます…</p>;
  }

  function move<T>(list: T[], index: number, dir: -1 | 1): T[] {
    const next = [...list];
    const to = index + dir;
    if (to < 0 || to >= next.length) return list;
    const [item] = next.splice(index, 1);
    next.splice(to, 0, item);
    return next;
  }

  const save = async () => {
    if (settings.notes.some((n) => isDailyLabel(n.label))) {
      setMessage("支援担当と鍵当番は全時間帯共通の欄で設定してください。");
      return;
    }
    const payload: Settings = {
      ...settings,
      tables: tables.map((table) => ({
        id: table.id,
        label: table.label.trim(),
        cols: Number(table.cols),
        zone: table.zone,
        seats: table.seatText
          .split(/[^0-9]+/)
          .filter(Boolean)
          .map((item) => Number(item)),
      })),
    };
    try {
      const saved = await api<{ version: number }>("/api/settings", {
        method: "PUT",
        body: JSON.stringify({ settings: payload, version }),
      });
      setVersion(saved.version);
      setMessage("保存しました。配置画面を開き直すと設定が反映されます。");
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "保存できませんでした");
    }
  }

  const reset = () => {
    const base = defaultSettings();
    setSettings({ ...base, managerStaffId: settings.managerStaffId, demo: settings.demo, facilityName: settings.facilityName });
    setTables(base.tables.map((table) => ({ ...table, seatText: table.seats.join(", ") })));
    setMessage("初期の卓・時間・作業場所に戻しました。保存するまで確定しません。");
  }

  return (
    <div className="page settings-page">
      <h1>設定</h1>
      <p className="lead">
        {locationName}の時間帯、卓と座席、座席の作業名、作業場所の初期名、メモ欄を変えられます。卓の追加や座席番号の変更は、この拠点のレイアウトだけに残ります。すでに記録した日の配置は、その日の画面に残ります。
      </p>
      {message && <p className="notice">{message}</p>}
      <AccountPanel />

      <section className="panel">
        <h2>全時間帯共通の担当</h2>
        <p className="muted">新しい日の支援担当には、この拠点の管理者が入ります。鍵当番は空欄で始まります。どちらも配置画面でその日だけ変更できます。</p>
        <label>
          管理者　
          <select
            aria-label="管理者（支援担当の初期値）"
            value={settings.managerStaffId ?? ""}
            onChange={(event) => setSettings({ ...settings, managerStaffId: event.target.value })}
          >
            <option value="">氏名を指定せず「管理者」と表示</option>
            {settings.managerStaffId && !staff.some((p) => p.id === settings.managerStaffId) && (
              <option disabled value={settings.managerStaffId}>名簿外のため「管理者」と表示</option>
            )}
            {staff.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      </section>

      <section className="panel">
        <h2>表示名</h2>
        <input
          className="text wide"
          value={settings.facilityName}
          maxLength={40}
          onChange={(event) => setSettings({ ...settings, facilityName: event.target.value })}
          aria-label="表示名"
        />
      </section>

      <section className="panel">
        <h2>時間帯</h2>
        {settings.slots.map((slot, index) => (
          <div key={slot.id} className="edit-line">
            <input
              value={slot.label}
              maxLength={40}
              aria-label="時間帯"
              onChange={(event) => {
                const slots = settings.slots.map((item) => (item.id === slot.id ? { ...item, label: event.target.value } : item));
                setSettings({ ...settings, slots });
              }}
            />
            <button type="button" className="btn small" onClick={() => setSettings({ ...settings, slots: move(settings.slots, index, -1) })}>
              上へ
            </button>
            <button type="button" className="btn small" onClick={() => setSettings({ ...settings, slots: move(settings.slots, index, 1) })}>
              下へ
            </button>
            <button
              type="button"
              className="btn small"
              disabled={settings.slots.length <= 1}
              onClick={() => setSettings({ ...settings, slots: settings.slots.filter((item) => item.id !== slot.id) })}
            >
              削除
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn"
          onClick={() => setSettings({ ...settings, slots: [...settings.slots, { id: newId("slot"), label: "新しい時間" }] })}
        >
          時間帯を追加
        </button>
        <p className="muted">時間帯を削除すると、その時間の記録は配置画面に出なくなります。</p>
      </section>

      <section className="panel">
        <h2>レイアウト設定</h2>
        <p className="muted">卓の追加、名前の変更、座席番号の変更ができます。座席番号は左上から右へ、その次の行へ、の順です。初期の座席表は紙と同じ1から24です。A卓の初期値は 1, 6, 2, 5, 3, 4（1と6が最上段）です。</p>
        {tables.map((table, index) => (
          <div key={table.id} className="table-edit">
            <input
              value={table.label}
              maxLength={20}
              aria-label="卓の名前"
              onChange={(event) => setTables(tables.map((item) => (item.id === table.id ? { ...item, label: event.target.value } : item)))}
            />
            <label>
              列
              <input
                className="num"
                type="number"
                min={1}
                max={6}
                value={table.cols}
                onChange={(event) =>
                  setTables(tables.map((item) => (item.id === table.id ? { ...item, cols: Number(event.target.value) } : item)))
                }
              />
            </label>
            <label>
              位置
              <select
                value={table.zone}
                onChange={(event) =>
                  setTables(
                    tables.map((item) =>
                      item.id === table.id ? { ...item, zone: event.target.value as TableZone } : item,
                    ),
                  )
                }
              >
                {Object.entries(zoneLabel).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <input
              className="seat-text"
              value={table.seatText}
              aria-label="座席番号"
              onChange={(event) =>
                setTables(tables.map((item) => (item.id === table.id ? { ...item, seatText: event.target.value } : item)))
              }
            />
            <button type="button" className="btn small" onClick={() => setTables(move(tables, index, -1))}>
              上へ
            </button>
            <button type="button" className="btn small" onClick={() => setTables(move(tables, index, 1))}>
              下へ
            </button>
            <button type="button" className="btn small" onClick={() => setTables(tables.filter((item) => item.id !== table.id))}>
              削除
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn"
          onClick={() =>
            setTables([...tables, { id: newId("t"), label: "新しい卓", cols: 2, zone: "extra", seatText: "" }])
          }
        >
          卓を追加
        </button>
      </section>

      <section className="panel">
        <h2>座席の作業</h2>
        <p className="muted">施設内の座席に割り当てる作業です。施設外の作業場所とは別に保存します。同じ作業はいつも同じ記号と色になります。</p>
        {(settings.works ?? []).map((work, index) => (
          <div key={work.id} className="edit-line">
            <span className="work-tag" aria-hidden="true">
              {workMark(settings.works ?? [], work.id)?.symbol}
            </span>
            <input
              value={work.name}
              maxLength={40}
              aria-label="座席の作業"
              onChange={(event) => {
                const works = settings.works.map((item) => (item.id === work.id ? { ...item, name: event.target.value } : item));
                setSettings({ ...settings, works });
              }}
            />
            <button type="button" className="btn small" onClick={() => setSettings({ ...settings, works: move(settings.works, index, -1) })}>
              上へ
            </button>
            <button type="button" className="btn small" onClick={() => setSettings({ ...settings, works: move(settings.works, index, 1) })}>
              下へ
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => setSettings({ ...settings, works: settings.works.filter((item) => item.id !== work.id) })}
            >
              削除
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn"
          onClick={() => setSettings({ ...settings, works: [...(settings.works ?? []), { id: newId("work"), name: "新しい作業" }] })}
        >
          作業を追加
        </button>
      </section>

      <section className="panel">
        <h2>作業場所の初期名</h2>
        <p className="muted">新しく開く時間帯の初期値です。各時間の名前は配置画面でその場で変えられます。</p>
        {settings.areas.filter((area) => !isSpecialAreaId(area.id)).map((area, index, list) => (
          <div key={area.id} className="edit-line">
            <input
              value={area.name}
              maxLength={40}
              aria-label="作業場所"
              onChange={(event) => {
                const areas = settings.areas.map((item) => (item.id === area.id ? { ...item, name: event.target.value } : item));
                setSettings({ ...settings, areas });
              }}
            />
            <button
              type="button"
              className="btn small"
              onClick={() => {
                const regular = list.map((item) => ({ ...item }));
                setSettings({ ...settings, areas: [...move(regular, index, -1), ...SPECIAL_AREAS] });
              }}
            >
              上へ
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                const regular = list.map((item) => ({ ...item }));
                setSettings({ ...settings, areas: [...move(regular, index, 1), ...SPECIAL_AREAS] });
              }}
            >
              下へ
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => setSettings({ ...settings, areas: [...settings.areas.filter((item) => item.id !== area.id && !isSpecialAreaId(item.id)), ...SPECIAL_AREAS] })}
            >
              削除
            </button>
          </div>
        ))}
        <p className="muted">「外部の人とのモニタリング」と「内部の個別支援計画作成会議」は配置画面の固定欄です。ここでは変えられません。</p>
        {SPECIAL_AREAS.map((area) => (
          <div key={area.id} className="edit-line">
            <input value={area.name} readOnly aria-label="固定の場所" />
          </div>
        ))}
        <button
          type="button"
          className="btn"
          onClick={() =>
            setSettings({
              ...settings,
              areas: [...settings.areas.filter((item) => !isSpecialAreaId(item.id)), { id: newId("area"), name: "新しい作業場所" }, ...SPECIAL_AREAS],
            })
          }
        >
          作業場所を追加
        </button>
      </section>

      <section className="panel">
        <h2>メモ欄の初期名</h2>
        {settings.notes.map((note, index) => (
          <div key={note.id} className="edit-line">
            <input
              value={note.label}
              maxLength={30}
              aria-label="メモ欄"
              onChange={(event) => {
                const notes = settings.notes.map((item) => (item.id === note.id ? { ...item, label: event.target.value } : item));
                setSettings({ ...settings, notes });
              }}
            />
            <button type="button" className="btn small" onClick={() => setSettings({ ...settings, notes: move(settings.notes, index, -1) })}>
              上へ
            </button>
            <button type="button" className="btn small" onClick={() => setSettings({ ...settings, notes: move(settings.notes, index, 1) })}>
              下へ
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => setSettings({ ...settings, notes: settings.notes.filter((item) => item.id !== note.id) })}
            >
              削除
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn"
          onClick={() => setSettings({ ...settings, notes: [...settings.notes, { id: newId("note"), label: "メモ" }] })}
        >
          メモ欄を追加
        </button>
      </section>

      <div className="save-bar">
        <button type="button" className="btn primary" onClick={() => void save()}>
          保存する
        </button>
        <button type="button" className="btn" onClick={reset}>
          初期の配置に戻す
        </button>
      </div>
    </div>
  );
}
