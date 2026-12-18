"use client";

import { seatKey } from "@/lib/slot-ops";
import { seatRows } from "@/lib/seat-times";
import type { SeatEdit } from "./SeatTimeDialog";
import type { PersonRef, TableConfig, TableZone, SlotState } from "@/lib/types";

type Props = {
  tables: TableConfig[];
  slot: SlotState;
  times: string[];
  onEdit?: (edit: SeatEdit) => void;
  overId?: string | null;
  selectedId?: string | null;
  mode?: "screen" | "print";
  onPointerDown?: (event: React.PointerEvent, person: PersonRef | null) => void;
};

const zones: TableZone[] = ["left", "top", "bottom", "extra"];

export function FloorPlan({ tables, slot, times, onEdit, overId, selectedId, mode = "screen", onPointerDown }: Props) {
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
                slot={slot} times={times} onEdit={onEdit}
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
                  slot={slot} times={times} onEdit={onEdit}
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
                  slot={slot} times={times} onEdit={onEdit}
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
              slot={slot} times={times} onEdit={onEdit}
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
  slot, times, onEdit,
  overId,
  selectedId,
  interactive,
  onPointerDown,
}: {
  table: TableConfig;
  slot: SlotState;
  times: string[];
  onEdit?: (edit: SeatEdit) => void;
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
          const person = slot.seats[key] ?? null;
          const rows = seatRows(slot, key, times.length - 1);
          const partial = !person && rows.length > 0;
          const canEdit = interactive && times.length > 1 && person?.kind !== "staff";
          const free = rows.reduce((sum,r) => sum + r.end - r.start, 0) < times.length - 1;
          const dropId = `seat:${key}`;
          const className = [
            "seat",
            partial ? "seat-partial" : person ? "filled" : "empty",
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
              {canEdit && (!partial || free) && <button type="button" className="seat-clock"
                aria-label={table.label + seat + "番 " + (person ? "時間を編集" : "予定を追加")}
                onClick={() => onEdit?.({ key, row: person ? rows[0] : undefined })}>
                {person ? "時間" : "＋"}
              </button>}
              {person && <span className="seat-name">{person.name}</span>}
              {partial && rows.map(row => {
                const user = slot.attendance.find(p => p.id === row.id);
                const content = <><b>{user?.name}</b><small>{times[row.start]}〜{times[row.end]}</small></>;
                return interactive ?
                  <button type="button" className="seat-period" key={row.start}
                    onClick={() => onEdit?.({ key, row })}>{content}</button> :
                  <span className="seat-period" key={row.start}>{content}</span>;
              })}
            </div>
          );
        })}
      </div>
    </section>
  );
}
