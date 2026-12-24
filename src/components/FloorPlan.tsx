"use client";

import { isFullSpan, spanLabel } from "@/lib/quarter";
import { seatKey } from "@/lib/slot-ops";
import type { DragPerson, TableConfig, TableZone, TimedPerson } from "@/lib/types";

type Props = {
  tables: TableConfig[];
  seats: Record<string, TimedPerson[]>;
  times?: string[];
  overId?: string | null;
  selectedId?: string | null;
  mode?: "screen" | "print";
  onPointerDown?: (event: React.PointerEvent, person: DragPerson | null) => void;
};

const zones: TableZone[] = ["left", "top", "bottom", "extra"];

export function FloorPlan({ tables, seats, times = [], overId, selectedId, mode = "screen", onPointerDown }: Props) {
  const grouped = Object.fromEntries(zones.map((zone) => [zone, tables.filter((table) => table.zone === zone)])) as Record<
    TableZone,
    TableConfig[]
  >;
  const interactive = mode === "screen";
  return (
    <div className={mode === "print" ? "floor print-floor" : "floor"}>
      <div className="floor-body">
        {grouped.left.length > 0 && (
          <div className="floor-left">
            {grouped.left.map((table) => (
              <TableCard
                key={table.id}
                table={table}
                seats={seats}
                times={times}
                overId={overId ?? null}
                selectedId={selectedId ?? null}
                interactive={interactive}
                onPointerDown={onPointerDown}
              />
            ))}
          </div>
        )}
        <div className="floor-right">
          {grouped.top.length > 0 && (
            <div className="floor-row">
              {grouped.top.map((table) => (
                <TableCard
                  key={table.id}
                  table={table}
                  seats={seats}
                  times={times}
                  overId={overId ?? null}
                  selectedId={selectedId ?? null}
                  interactive={interactive}
                  onPointerDown={onPointerDown}
                />
              ))}
            </div>
          )}
          {grouped.bottom.length > 0 && (
            <div className="floor-row">
              {grouped.bottom.map((table) => (
                <TableCard
                  key={table.id}
                  table={table}
                  seats={seats}
                  times={times}
                  overId={overId ?? null}
                  selectedId={selectedId ?? null}
                  interactive={interactive}
                  onPointerDown={onPointerDown}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      {grouped.extra.length > 0 && (
        <div className="floor-extra">
          {grouped.extra.map((table) => (
            <TableCard
              key={table.id}
              table={table}
              seats={seats}
              times={times}
              overId={overId ?? null}
              selectedId={selectedId ?? null}
              interactive={interactive}
              onPointerDown={onPointerDown}
            />
          ))}
        </div>
      )}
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
  onPointerDown,
}: {
  table: TableConfig;
  seats: Record<string, TimedPerson[]>;
  times: string[];
  overId: string | null;
  selectedId: string | null;
  interactive: boolean;
  onPointerDown?: (event: React.PointerEvent, person: DragPerson | null) => void;
}) {
  return (
    <section className="table-card" aria-label={table.label}>
      <h3 className="table-cap">{table.label}</h3>
      <div
        className="table-grid"
        style={{ gridTemplateColumns: `repeat(${table.cols}, ${interactive ? "88px" : "18mm"})` }}
      >
        {table.seats.map((seat) => {
          const key = seatKey(table.id, seat);
          const occupants = seats[key] ?? [];
          const count = Math.max(times.length - 1, 1);
          const dropId = `seat:${key}`;
          const className = [
            "seat",
            occupants.length > 0 ? "filled" : "empty",
            occupants.length > 0 && occupants.every((person) => person.kind === "staff") ? "staff" : "",
            overId === dropId ? "over" : "",
            occupants.some((person) => person.id === selectedId) ? "selected" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <div
              key={key}
              className={className}
              data-drop={interactive ? dropId : undefined}
              onPointerDown={interactive ? (event) => onPointerDown?.(event, null) : undefined}
            >
              <span className="seat-no">{seat}</span>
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
                      interactive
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
        })}
      </div>
    </section>
  );
}
