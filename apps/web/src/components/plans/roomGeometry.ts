export type RoomRect = { x: number; y: number; width: number; height: number };
const EPSILON = 1e-9;

/** Berührung an einer Kante verbindet Flächen, eine einzelne Ecke dagegen nicht. */
export function roomComponentCount(parts: readonly RoomRect[]) {
  const visited = new Set<number>();
  let count = 0;
  for (let i = 0; i < parts.length; i++) {
    if (visited.has(i)) continue;
    count++;
    const pending = [i];
    visited.add(i);
    while (pending.length) {
      const a = parts[pending.pop()!];
      for (let j = 0; j < parts.length; j++) {
        if (visited.has(j)) continue;
        const b = parts[j];
        const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        if ((overlapX > EPSILON && overlapY >= -EPSILON) || (overlapY > EPSILON && overlapX >= -EPSILON)) {
          visited.add(j);
          pending.push(j);
        }
      }
    }
  }
  return count;
}

/** Nur nahe Kanten mit passender Gegenüberlage einrasten, niemals entfernte Bereiche überbrücken. */
export function snapRoomRect(
  rect: RoomRect,
  parts: readonly RoomRect[],
  tolerance: { x: number; y: number },
): RoomRect {
  const overlaps = (lo: number, hi: number, otherLo: number, otherHi: number, margin: number) =>
    Math.min(hi, otherHi) - Math.max(lo, otherLo) >= -margin;
  const xs = parts
    .filter((a) => overlaps(rect.y, rect.y + rect.height, a.y, a.y + a.height, tolerance.y))
    .flatMap((a) => [a.x, a.x + a.width]);
  const ys = parts
    .filter((a) => overlaps(rect.x, rect.x + rect.width, a.x, a.x + a.width, tolerance.x))
    .flatMap((a) => [a.y, a.y + a.height]);
  const nearest = (value: number, edges: number[], limit: number) => {
    let result = value,
      distance = limit + EPSILON;
    for (const edge of edges) {
      const delta = Math.abs(value - edge);
      if (delta < distance) {
        result = edge;
        distance = delta;
      }
    }
    return result;
  };
  const left = nearest(rect.x, xs, tolerance.x),
    right = nearest(rect.x + rect.width, xs, tolerance.x);
  const top = nearest(rect.y, ys, tolerance.y),
    bottom = nearest(rect.y + rect.height, ys, tolerance.y);
  const snappedX = (left !== rect.x || right !== rect.x + rect.width) && right - left >= 0.001;
  const snappedY = (top !== rect.y || bottom !== rect.y + rect.height) && bottom - top >= 0.001;
  return {
    x: snappedX ? left : rect.x,
    width: snappedX ? right - left : rect.width,
    y: snappedY ? top : rect.y,
    height: snappedY ? bottom - top : rect.height,
  };
}
