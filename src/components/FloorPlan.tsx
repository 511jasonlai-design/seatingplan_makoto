"use client";

import { isFullSpan, spanLabel } from "@/lib/quarter";
import {
  fitWorkNames,
  seatWorkId,
  tableWorkView,
  workMark,
  type SeatWorkMap,
} from "@/lib/seat-work";
import { seatKey } from "@/lib/slot-ops";
import type { DragPerson, PersonRef, TableConfig, TableZone, TimedPerson, WorkArea, WorkTemplate } from "@/lib/types";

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
  freeBoxes?: WorkArea[];
  nameOf?: (person: Pick<PersonRef, "id" | "name">) => string;
  onSeatPick?: (seat: number) => void;
  onPointerDown?: (event: React.PointerEvent, person: DragPerson | null) => void;
  onFreeBoxPointerDown?: (event: React.PointerEvent, boxId: string) => void;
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
  displayMode: _displayMode = "bands",
  pickMode = false,
  pickedSeats = [],
  freeBoxes = [],
  nameOf,
  onSeatPick,
  onPointerDown,
  onFreeBoxPointerDown,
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
      pickMode={interactive && pickMode}
      pickedSeats={pickedSeats}
      nameOf={nameOf}
      onSeatPick={onSeatPick}
      onPointerDown={onPointerDown}
    />
  );
  const topTables = mode === "print" ? [...grouped.top, ...grouped.extra] : grouped.top;
  const placed = freeBoxes.filter((box) => box.x != null && box.y != null);
  return (
    <div className={mode === "print" ? "floor print-floor floor-canvas" : "floor floor-canvas"} data-floor-canvas={interactive ? "1" : undefined}>
      <div className="floor-body">
        {grouped.left.length > 0 && <div className="floor-left">{grouped.left.map(card)}</div>}
        <div className="floor-right">
          {topTables.length > 0 && <div className="floor-row">{topTables.map(card)}</div>}
          {grouped.bottom.length > 0 && <div className="floor-row">{grouped.bottom.map(card)}</div>}
        </div>
      </div>
      {mode !== "print" && grouped.extra.length > 0 && <div className="floor-extra">{grouped.extra.map(card)}</div>}
      {placed.map((box) => (
        <FreeBoxOnFloor
          key={box.id}
          box={box}
          times={times}
          interactive={interactive}
          selectedId={selectedId ?? null}
          overId={overId ?? null}
          nameOf={nameOf}
          onPointerDown={onPointerDown}
          onFreeBoxPointerDown={onFreeBoxPointerDown}
        />
      ))}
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
  pickMode,
  pickedSeats,
  nameOf,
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
  pickMode: boolean;
  pickedSeats: number[];
  nameOf?: (person: Pick<PersonRef, "id" | "name">) => string;
  onSeatPick?: (seat: number) => void;
  onPointerDown?: (event: React.PointerEvent, person: DragPerson | null) => void;
}) {
  const view = tableWorkView(table, seatWorks, works);
  const budget = Math.max(4, table.cols * 5);
  const workNames = fitWorkNames(view.headingNames, budget);
  return (
    <section className="table-card" aria-label={table.label}>
      <h3 className="table-cap">
        <span className="table-name">{table.label}</span>
        {workNames.length > 0 && (
          <span className="table-works">
            {workNames.map((name) => (
              <span key={name} className="table-work">
                {name}
              </span>
            ))}
          </span>
        )}
      </h3>
      <div className="table-block">
        <div
          className="table-grid"
          style={{ gridTemplateColumns: `repeat(${table.cols}, ${interactive ? "88px" : "15mm"})` }}
        >
          {table.seats.map((seat) => (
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
              nameOf={nameOf}
              onSeatPick={onSeatPick}
              onPointerDown={onPointerDown}
            />
          ))}
        </div>
      </div>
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
  nameOf,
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
  nameOf?: (person: Pick<PersonRef, "id" | "name">) => string;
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
          {mark ? mark.symbol : ""}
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
            <span className="seat-name">{nameOf ? nameOf(person) : person.name}</span>
            {label ? <span className="seat-time">{label}</span> : null}
          </div>
        );
      })}
    </div>
  );
}

function FreeBoxOnFloor({
  box,
  times,
  interactive,
  selectedId,
  overId,
  nameOf,
  onPointerDown,
  onFreeBoxPointerDown,
}: {
  box: WorkArea;
  times: string[];
  interactive: boolean;
  selectedId: string | null;
  overId: string | null;
  nameOf?: (person: Pick<PersonRef, "id" | "name">) => string;
  onPointerDown?: (event: React.PointerEvent, person: DragPerson | null) => void;
  onFreeBoxPointerDown?: (event: React.PointerEvent, boxId: string) => void;
}) {
  const peopleId = `area-people:${box.id}`;
  const person = box.people[0];
  const time = person && times[person.start] && times[person.end] ? `${times[person.start]}〜${times[person.end]}` : "";
  return (
    <article
      className={overId === peopleId ? "free-box on-floor over" : "free-box on-floor"}
      style={{ left: `${box.x}%`, top: `${box.y}%` }}
      data-drop={interactive ? peopleId : undefined}
      aria-label={box.name}
    >
      <header
        className="free-box-head"
        onPointerDown={interactive ? (event) => onFreeBoxPointerDown?.(event, box.id) : undefined}
      >
        <strong>{box.name}</strong>
        {time && <span>{time}</span>}
      </header>
      {person ? (
        <div
          className={selectedId === person.id ? "seat-chip selected" : "seat-chip"}
          data-person-id={person.id}
          onPointerDown={
            interactive
              ? (event) => {
                  event.stopPropagation();
                  onPointerDown?.(event, {
                    ...person,
                    drag: { kind: "placed", place: { type: "area-people", areaId: box.id }, start: person.start, end: person.end },
                  });
                }
              : undefined
          }
        >
          <span className="seat-name">{nameOf ? nameOf(person) : person.name}</span>
        </div>
      ) : (
        interactive && <span className="muted">利用者をドロップ</span>
      )}
    </article>
  );
}
