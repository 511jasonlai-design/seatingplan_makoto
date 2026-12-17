"use client";

import { seatKey } from "@/lib/slot-ops";
import type { PersonRef, TableConfig, TableZone } from "@/lib/types";

type Props = {
  tables: TableConfig[];
  seats: Record<string, PersonRef | null>;
  overId?: string | null;
  selectedId?: string | null;
  mode?: "screen" | "print";
  onPointerDown?: (event: React.PointerEvent, person: PersonRef | null) => void;
};

const zones: TableZone[] = ["left", "top", "bottom", "extra"];

export function FloorPlan({ tables, seats, overId, selectedId, mode = "screen", onPointerDown }: Props) {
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
  overId,
  selectedId,
  interactive,
  onPointerDown,
}: {
  table: TableConfig;
  seats: Record<string, PersonRef | null>;
  overId: string | null;
  selectedId: string | null;
  interactive: boolean;
  onPointerDown?: (event: React.PointerEvent, person: PersonRef | null) => void;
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
          const person = seats[key] ?? null;
          const dropId = `seat:${key}`;
          const className = [
            "seat",
            person ? "filled" : "empty",
            person?.kind === "staff" ? "staff" : "",
            overId === dropId ? "over" : "",
            person && selectedId === person.id ? "selected" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <div
              key={key}
              className={className}
              data-drop={interactive ? dropId : undefined}
              data-person-id={person?.id}
              onPointerDown={interactive ? (event) => onPointerDown?.(event, person) : undefined}
            >
              <span className="seat-no">{seat}</span>
              {person ? <span className="seat-name">{person.name}</span> : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
