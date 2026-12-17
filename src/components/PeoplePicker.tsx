"use client";

import { useMemo, useState } from "react";
import { personLabel } from "@/lib/people";
import type { PersonRef } from "@/lib/types";

type Props = {
  title: string;
  people: PersonRef[];
  selectedIds: string[];
  note?: string;
  onClose: () => void;
  onApply: (people: PersonRef[]) => void;
};

export function PeoplePicker({ title, people, selectedIds, note, onClose, onApply }: Props) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(() => new Set(selectedIds));
  const visible = useMemo(() => {
    const q = query.trim();
    return people.filter((person) => !q || personLabel(person).includes(q));
  }, [people, query]);

  function toggle(id: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="picker-title">
      <div className="modal-card picker-card">
        <h2 id="picker-title">{title}</h2>
        {note && <p className="muted">{note}</p>}
        <input
          className="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="名前や番号で絞り込み"
          aria-label="絞り込み"
        />
        <div className="picker-tools">
          <button
            type="button"
            className="btn small"
            onClick={() =>
              setPicked((prev) => {
                const next = new Set(prev);
                for (const person of visible) next.add(person.id);
                return next;
              })
            }
          >
            表示中をすべて選択
          </button>
          <button type="button" className="btn small" onClick={() => setPicked(new Set())}>
            選択を解除
          </button>
          <span className="muted">{picked.size}人</span>
        </div>
        <div className="checks">
          {visible.length === 0 && <p className="muted">該当する人がいません。</p>}
          {visible.map((person) => (
            <label key={person.id} className="check-row">
              <input type="checkbox" checked={picked.has(person.id)} onChange={() => toggle(person.id)} />
              <span>{personLabel(person)}</span>
              {person.kind === "guest" && <em className="tag">名簿外</em>}
            </label>
          ))}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            キャンセル
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => onApply(people.filter((person) => picked.has(person.id)))}
          >
            決定
          </button>
        </div>
      </div>
    </div>
  );
}
