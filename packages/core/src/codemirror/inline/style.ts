/** Putting a style on letters and taking it off. */

import { type Cover, type Inline, nested, type Style } from "./model";

interface Range {
  readonly from: number;
  readonly to: number;
}

const CODE = "InlineCode";

/** `range` without what lies in one of `holes`. */
function outside(range: Range, holes: readonly Range[]): Range[] {
  return holes.reduce<Range[]>(
    (parts, hole) =>
      parts.flatMap(({ from, to }) => (hole.to <= from || to <= hole.from ? [{ from, to }] : [{ from, to: hole.from }, { from: hole.to, to }].filter((part) => part.from < part.to))),
    [range],
  );
}

/** `range` cut at each of `places` inside it. */
function cutAt({ from, to }: Range, places: readonly number[]): Range[] {
  const inside = [...new Set(places)].filter((place) => from < place && place < to).sort((a, b) => a - b);
  return [from, ...inside].map((start, i) => ({ from: start, to: inside[i] ?? to }));
}

/** `inline` with `style` on `from` to `to`, as one with the same style where
 *  it touches it. Markers in code are code, so code stands inside every other
 *  style, and no other stands on a part of it. */
export function withStyle(inline: Inline, from: number, to: number, style: Style): Inline {
  const near = inline.covers.filter((cover) => cover.style.name === style.name && cover.from <= to && from <= cover.to);
  const others = inline.covers.filter((cover) => !near.includes(cover));
  const whole = { from: Math.min(from, ...near.map((cover) => cover.from)), to: Math.max(to, ...near.map((cover) => cover.to)) };
  const written = near[0]?.style ?? style;
  const parts =
    style.name === CODE
      ? cutAt(whole, others.flatMap((cover) => [cover.from, cover.to]))
      : outside(whole, others.filter((cover) => cover.style.name === CODE && !(whole.from <= cover.from && cover.to <= whole.to)));
  const added = parts.map((part): Cover => ({ ...part, style: written }));
  // Of two on the same letters the last is the inner one.
  return { ...inline, covers: nested(style.name === CODE ? [...others, ...added] : [...added, ...others]) };
}

/** `inline` without the style named `name` on `from` to `to`. */
export function withoutStyle(inline: Inline, from: number, to: number, name: string): Inline {
  const covers = inline.covers.flatMap((cover) => (cover.style.name === name ? outside(cover, [{ from, to }]).map((part) => ({ ...cover, ...part })) : [cover]));
  return { ...inline, covers: nested(covers) };
}

/** Whether every letter from `from` to `to` has the style. */
export function hasStyle({ text, covers }: Inline, from: number, to: number, name: string): boolean {
  const own = covers.filter((cover) => cover.style.name === name);
  for (let at = from; at < to; at++) if (/\S/.test(text[at]) && !own.some((cover) => cover.from <= at && at < cover.to)) return false;
  return true;
}
