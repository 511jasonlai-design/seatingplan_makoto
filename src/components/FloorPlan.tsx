"use client";

import { isFullSpan, spanLabel } from "@/lib/quarter";
import {
  formatSeatList,
  seatWorkId,
  tableWorkView,
  workMark,
  workName,
  type SeatWorkMap,
} from "@/lib/seat-work";
import { seatKey } from "@/lib/slot-ops";
import type { DragPerson, TableConfig, TableZone, TimedPerson, WorkTemplate } from "@/lib/types";

type DisplayMode = "bands" | "compact";

type Props = {
  tables: TableConfig[];
  seats: Record<string, TimedPerson[]>;
  times?: string[];
  overId?: string | null;
  selectedId?: string | null;
  mode?: "screen" | "print";
  works?: WorkTemplate[];
  seatWorks?: SeatWorkMap;
  displayMode?: DisplayMode;
  pickMode?: boolean;
  pickedSeats?: number[];
  onSeatPick?: (seat: number) => void;
  onPointerDown?: (event: React.PointerEvent, person: DragPerson | null) => void;
};

const zones: TableZone[] = ["left", "top", "bottom", "extra"];

export function FloorPlan({
  tables,
  seats,
  times = [],
  overId,
  selectedId,
  mode = "screen",
  works = [],
  seatWorks = {},
  displayMode = "bands",
  pickMode = false,
  pickedSeats = [],
  onSeatPick,
  onPointerDown,
}: Props) {
  const grouped = Object.fromEntries(zones.map((zone) => [zone, tables.filter((table) => table.zone === zone)])) as Record<
    TableZone,
    TableConfig[]
  >;
  const interactive = mode === "screen";
  const card = (table: TableConfig) => (
    <TableCard
      key={table.id}
      table={table}
      seats={seats}
      times={times}
      overId={overId ?? null}
      selectedId={selectedId ?? null}
      interactive={interactive}
      works={works}
      seatWorks={seatWorks}
      displayMode={mode === "print" ? "compact" : displayMode}
      pickMode={interactive && pickMode}
      pickedSeats={pickedSeats}
      onSeatPick={onSeatPick}
      onPointerDown={onPointerDown}
    />
  );
  const topTables = mode === "print" ? [...grouped.top, ...grouped.extra] : grouped.top;
  return (
    <div className={mode === "print" ? "floor print-floor" : "floor"}>
      <div className="floor-body">
        {grouped.left.length > 0 && <div className="floor-left">{grouped.left.map(card)}</div>}
        <div className="floor-right">
          {topTables.length > 0 && <div className="floor-row">{topTables.map(card)}</div>}
          {grouped.bottom.length > 0 && <div className="floor-row">{grouped.bottom.map(card)}</div>}
        </div>
      </div>
      {mode !== "print" && grouped.extra.length > 0 && <div className="floor-extra">{grouped.extra.map(card)}</div>}
    </div>
  );
}

function TableCard({
  table,
  seats,
  times,
  overId,
  selectedId,
  interactive,
  works,
  seatWorks,
  displayMode,
  pickMode,
  pickedSeats,
  onSeatPick,
  onPointerDown,
}: {
  table: TableConfig;
  seats: Record<string, TimedPerson[]>;
  times: string[];
  overId: string | null;
  selectedId: string | null;
  interactive: boolean;
  works: WorkTemplate[];
  seatWorks: SeatWorkMap;
  displayMode: DisplayMode;
  pickMode: boolean;
  pickedSeats: number[];
  onSeatPick?: (seat: number) => void;
  onPointerDown?: (event: React.PointerEvent, person: DragPerson | null) => void;
}) {
  const view = tableWorkView(table, seatWorks, works);
  const showBands = displayMode === "bands" && view.pattern === "B";
  const seatGroups = showBands ? view.bands.map((band) => band.seats) : [table.seats];
  return (
    <section className="table-card" aria-label={table.label}>
      <h3 className="table-cap">
        <span>{table.label}</span>
        {view.pattern === "A" && <span className="table-work">{view.heading}</span>}
        {view.pattern === "D" && <span className="table-work unset">未設定</span>}
        {(view.pattern === "B" || view.pattern === "C") && <span className="table-work">{view.heading}</span>}
      </h3>
      {(view.pattern === "C" || (view.pattern === "B" && displayMode === "compact") || (view.unsetSeats.length > 0 && view.pattern !== "D" && view.pattern !== "B")) && (
        <ul className="table-work-legend">
          {view.legend.map((row) => (
            <li key={row.workId || "unset"}>
              <WorkTag works={works} workId={row.workId} />
              <span>{formatSeatList(row.seats)}</span>
            </li>
          ))}
        </ul>
      )}
      {seatGroups.map((group, index) => {
        const band = showBands ? view.bands[index] : null;
        return (
          <div key={`${table.id}-${index}`} className="table-block">
            {band && (
              <div
                className={band.workId ? "work-band" : "work-band unset"}
                style={bandStyle(works, band.workId)}
              >
                <WorkTag works={works} workId={band.workId} />
                <span>{formatSeatList(band.seats)}</span>
              </div>
            )}
            <div
              className="table-grid"
              style={{ gridTemplateColumns: `repeat(${table.cols}, ${interactive ? "88px" : "15mm"})` }}
            >
              {group.map((seat) => (
                <SeatCell
                  key={seatKey(table.id, seat)}
                  table={table}
                  seat={seat}
                  seats={seats}
                  times={times}
                  overId={overId}
                  selectedId={selectedId}
                  interactive={interactive}
                  works={works}
                  workId={seatWorkId(seatWorks, seat)}
                  picked={pickedSeats.includes(seat)}
                  pickMode={pickMode}
                  onSeatPick={onSeatPick}
                  onPointerDown={onPointerDown}
                />
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}

function SeatCell({
  table,
  seat,
  seats,
  times,
  overId,
  selectedId,
  interactive,
  works,
  workId,
  picked,
  pickMode,
  onSeatPick,
  onPointerDown,
}: {
  table: TableConfig;
  seat: number;
  seats: Record<string, TimedPerson[]>;
  times: string[];
  overId: string | null;
  selectedId: string | null;
  interactive: boolean;
  works: WorkTemplate[];
  workId: string;
  picked: boolean;
  pickMode: boolean;
  onSeatPick?: (seat: number) => void;
  onPointerDown?: (event: React.PointerEvent, person: DragPerson | null) => void;
}) {
  const key = seatKey(table.id, seat);
  const occupants = seats[key] ?? [];
  const count = Math.max(times.length - 1, 1);
  const dropId = `seat:${key}`;
  const mark = workId ? workMark(works, workId) : null;
  const className = [
    "seat",
    occupants.length > 0 ? "filled" : "empty",
    occupants.length > 0 && occupants.every((person) => person.kind === "staff") ? "staff" : "",
    overId === dropId ? "over" : "",
    occupants.some((person) => person.id === selectedId) ? "selected" : "",
    workId ? "has-work" : "no-work",
    picked ? "picked" : "",
    pickMode ? "pickable" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      className={className}
      style={mark ? { background: mark.tint } : undefined}
      data-drop={interactive && !pickMode ? dropId : undefined}
      data-seat={seat}
      onPointerDown={
        interactive
          ? (event) => {
              if (pickMode) {
                event.preventDefault();
                onSeatPick?.(seat);
                return;
              }
              onPointerDown?.(event, null);
            }
          : undefined
      }
    >
      <span className="seat-no">
        {seat}
        <span className="seat-work-mark" aria-hidden="true">
          {mark ? mark.symbol : "—"}
        </span>
      </span>
      {occupants.map((person) => {
        const full = isFullSpan(person.start, person.end, count);
        const label = full ? "" : spanLabel(times, person.start, person.end);
        const dragPerson: DragPerson = {
          ...person,
          drag: { kind: "placed", place: { type: "seat", key }, start: person.start, end: person.end },
        };
        return (
          <div
            key={`${person.id}-${person.start}`}
            className={["seat-chip", full ? "" : "short", selectedId === person.id ? "selected" : ""].filter(Boolean).join(" ")}
            data-person-id={person.id}
            onPointerDown={
              interactive && !pickMode
                ? (event) => {
                    event.stopPropagation();
                    onPointerDown?.(event, dragPerson);
                  }
                : undefined
            }
          >
            <span className="seat-name">{person.name}</span>
            {label ? <span className="seat-time">{label}</span> : null}
          </div>
        );
      })}
    </div>
  );
}

function WorkTag({ works, workId }: { works: WorkTemplate[]; workId: string }) {
  if (!workId) return <span className="work-tag unset">— 未設定</span>;
  const mark = workMark(works, workId);
  return (
    <span className="work-tag" style={mark ? { color: mark.ink } : undefined}>
      {mark?.symbol ?? "●"} {workName(works, workId)}
    </span>
  );
}

function bandStyle(works: WorkTemplate[], workId: string): React.CSSProperties | undefined {
  const mark = workId ? workMark(works, workId) : null;
  return mark ? { background: mark.tint, color: mark.ink } : undefined;
}
