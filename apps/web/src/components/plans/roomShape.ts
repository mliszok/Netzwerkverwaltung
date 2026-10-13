type Rectangle = { x: number; y: number; width: number; height: number };
type Interval = [number, number];
const coord = (n: number) => Math.round(n * 1000 * 1e6) / 1e6;

/** Vereinigung von Rechtecken: Füllung und ausschließlich äußere Kanten.
 * Die Streifenzerlegung erhält auch Aussparungen und getrennte Teilflächen.
 * Koordinaten sind in der 1000 × 1000 Viewbox; keine Bild-/Zoom-Abhängigkeit.
 */
export function roomShape(rectangles: readonly Rectangle[]) {
  const rects = rectangles.map((r) => ({
    left: coord(r.x),
    right: coord(r.x + r.width),
    top: coord(r.y),
    bottom: coord(r.y + r.height),
  }));
  const xs = [...new Set(rects.flatMap((r) => [r.left, r.right]))].sort((a, b) => a - b);
  let previous: Interval[] = [];
  const fill: string[] = [],
    outline: string[] = [];
  const vertical = (x: number, before: Interval[], after: Interval[]) => {
    const events = [
      ...before.flatMap(([lo, hi]) => [
        [lo, 0, 1],
        [hi, 0, -1],
      ]),
      ...after.flatMap(([lo, hi]) => [
        [lo, 1, 1],
        [hi, 1, -1],
      ]),
    ].sort((a, b) => a[0] - b[0]);
    const depths = [0, 0];
    for (let i = 0; i < events.length;) {
      const y = events[i][0];
      while (i < events.length && events[i][0] === y) {
        depths[events[i][1]] += events[i][2];
        i++;
      }
      if (i < events.length && depths[0] > 0 !== depths[1] > 0) outline.push(`M${x} ${y}V${events[i][0]}`);
    }
  };
  for (let i = 0; i < xs.length - 1; i++) {
    const x = xs[i],
      nextX = xs[i + 1];
    const intervals = rects
      .filter((r) => r.left <= x && r.right >= nextX)
      .map((r) => [r.top, r.bottom] as Interval)
      .sort((a, b) => a[0] - b[0]);
    const merged: Interval[] = [];
    for (const [lo, hi] of intervals) {
      const last = merged[merged.length - 1];
      if (last && lo <= last[1]) last[1] = Math.max(last[1], hi);
      else merged.push([lo, hi]);
    }
    vertical(x, previous, merged);
    for (const [lo, hi] of merged) {
      fill.push(`M${x} ${lo}H${nextX}V${hi}H${x}Z`);
      outline.push(`M${x} ${lo}H${nextX}M${x} ${hi}H${nextX}`);
    }
    previous = merged;
  }
  if (xs.length) vertical(xs[xs.length - 1], previous, []);
  return { fill: fill.join(''), outline: outline.join('') };
}
