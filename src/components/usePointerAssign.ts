"use client";

import { useEffect, useRef, useState } from "react";
import { nearestPlacementDrop } from "@/lib/drop-target";
import type { DragPerson } from "@/lib/types";

export type Ghost = { person: DragPerson; x: number; y: number };

export function usePointerAssign(
  onAssign: (person: DragPerson, dropId: string) => void,
  onOpen?: (person: DragPerson) => void,
) {
  const onAssignRef = useRef(onAssign);
  onAssignRef.current = onAssign;
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  const selectedRef = useRef<DragPerson | null>(null);
  const [selected, setSelected] = useState<DragPerson | null>(null);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanupRef.current?.(), []);

  function choose(person: DragPerson | null) {
    selectedRef.current = person?.drag?.kind === "placed" ? null : person;
    setSelected(selectedRef.current);
  }

  function bind(event: React.PointerEvent, person: DragPerson | null) {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, input, textarea, select, a")) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const pointerId = event.pointerId;
    let dragging = false;
    const source = event.currentTarget as HTMLElement;

    function at(x: number, y: number) {
      const el = document.elementFromPoint(x, y);
      const direct = el?.closest("[data-drop]")?.getAttribute("data-drop") ?? null;
      const rects = [...document.querySelectorAll<HTMLElement>("[data-drop]")].map((node) => {
        const box = node.getBoundingClientRect();
        return { id: node.dataset.drop ?? "", left: box.left, top: box.top, right: box.right, bottom: box.bottom };
      });
      return {
        dropId: direct ?? nearestPlacementDrop(x, y, rects),
        personId: el?.closest("[data-person-id]")?.getAttribute("data-person-id") ?? null,
      };
    }

    function move(ev: PointerEvent) {
      if (ev.pointerId !== pointerId || !person) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!dragging && dx * dx + dy * dy < 64) return;
      if (!dragging) {
        dragging = true;
        try {
          source.setPointerCapture(pointerId);
        } catch {
          /* pointer may already be released */
        }
      }
      if (ev.cancelable) ev.preventDefault();
      setGhost({ person, x: ev.clientX, y: ev.clientY });
      setOverId(at(ev.clientX, ev.clientY).dropId);
      if (ev.clientY < 64) window.scrollBy(0, -16);
      else if (ev.clientY > window.innerHeight - 36) window.scrollBy(0, 16);
    }

    function finish(ev: PointerEvent) {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      cleanupRef.current = null;
      const hit = at(ev.clientX, ev.clientY);
      const armed = selectedRef.current;
      const placed = person?.drag?.kind === "placed";
      if (dragging && person) {
        if (hit.dropId) onAssignRef.current(person, hit.dropId);
        else if (placed) onAssignRef.current(person, "pool");
        choose(placed || hit.dropId ? null : person);
      } else if (placed && person) {
        onOpenRef.current?.(person);
      } else if (armed && hit.dropId && hit.personId !== armed.id && !hit.dropId.startsWith("tanto:")) {
        onAssignRef.current(armed, hit.dropId);
        choose(null);
      } else if (person && hit.personId) {
        choose(armed?.id === person.id ? null : person);
      } else if (!hit.dropId) {
        choose(null);
      }
      setGhost(null);
      setOverId(null);
    }

    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    cleanupRef.current = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
  }

  return { bind, selected, ghost, overId, clear: () => choose(null) };
}
