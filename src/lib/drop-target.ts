export const DROP_SNAP_PX = 28;

export type DropRect = {
  id: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
};

const PLACEMENT_DROP = /^(seat:|area-people:|area-staff:|tanto:|consult$|absent$)/;

export function isPlacementDrop(id: string): boolean {
  return PLACEMENT_DROP.test(id);
}

export function distanceToRect(x: number, y: number, rect: DropRect): number {
  const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
  const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
  return Math.hypot(dx, dy);
}

export function nearestPlacementDrop(x: number, y: number, rects: DropRect[], snap = DROP_SNAP_PX): string | null {
  let best: string | null = null;
  let bestDist = snap;
  for (const rect of rects) {
    if (!isPlacementDrop(rect.id)) continue;
    const dist = distanceToRect(x, y, rect);
    if (dist <= bestDist) {
      bestDist = dist;
      best = rect.id;
    }
  }
  return best;
}

export function printSlotPages<T>(slots: T[]): T[][] {
  if (slots.length <= 3) return [slots];
  return [slots.slice(0, 3), slots.slice(3)];
}
