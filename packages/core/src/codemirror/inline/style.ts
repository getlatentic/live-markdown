/** Putting a style on letters and taking it off. */

import { type Cover, type Inline, isPlain, nested, type Part, type Style } from "./model";

const CODE = "InlineCode";

/** `range` without what lies in one of `holes`. */
function outside(range: Part, holes: readonly Part[]): Part[] {
  const parts: Part[] = [];
  let { from } = range;
  for (const hole of [...holes].sort((a, b) => a.from - b.from)) {
    if (hole.to <= from || range.to <= hole.from) continue;
    if (from < hole.from) parts.push({ from, to: hole.from });
    from = Math.max(from, hole.to);
  }
  if (from < range.to) parts.push({ from, to: range.to });
  return parts;
}

/** What `range` cuts and no style can stand on a part of: code, a wikilink's
 *  target, a formula. */
const cutBy = ({ covers, atoms }: Inline, range: Part): Part[] =>
  [...covers.filter(({ style }) => isPlain(style)), ...atoms].filter((whole) => whole.from < range.to && range.from < whole.to && !(range.from <= whole.from && whole.to <= range.to));

/** What is drawn of a wikilink's target, a formula and a footnote, and would
 *  be plain text in code. */
const drawnIn = ({ covers, atoms }: Inline): Part[] => [...covers.filter(({ style }) => isPlain(style) && style.name !== CODE), ...atoms.filter((atom) => atom.drawn)];

/** `part` without the spaces at its ends, or nothing where it is all spaces. */
function trimmed(text: string, { from, to }: Part): Part[] {
  const spaces = /^\s*/.exec(text.slice(from, to))![0].length;
  const end = from + text.slice(from, to).trimEnd().length;
  return from + spaces < end ? [{ from: from + spaces, to: end }] : [];
}

/** `range` cut at each of `places` inside it. */
function cutAt({ from, to }: Part, places: readonly number[]): Part[] {
  const inside = [...new Set(places)].filter((place) => from < place && place < to).sort((a, b) => a - b);
  return [from, ...inside].map((start, i) => ({ from: start, to: inside[i] ?? to }));
}

/** `inline` with `style` on `from` to `to`, as one with the same style where
 *  it touches it. Markers in code are code, so code stands inside every other
 *  style, and no other stands on a part of it. */
export function withStyle(inline: Inline, from: number, to: number, style: Style): Inline {
  const isNear = (cover: Cover) => cover.style.name === style.name && cover.from <= to && from <= cover.to;
  const near = inline.covers.filter(isNear);
  const others = inline.covers.filter((cover) => !isNear(cover));
  const written = near[0]?.style ?? style;
  const whole = { from: Math.min(from, ...near.map((cover) => cover.from)), to: Math.max(to, ...near.map((cover) => cover.to)) };
  const drawn = drawnIn({ ...inline, covers: others });
  const free = outside(whole, [...cutBy({ ...inline, covers: others }, whole), ...(style.name === CODE ? drawn : [])]);
  const parts = style.name === CODE ? free.flatMap((part) => cutAt(part, others.flatMap((cover) => [cover.from, cover.to]))).flatMap((part) => (free.length > 1 ? trimmed(inline.text, part) : [part])) : free;
  const added = parts.map((part): Cover => ({ ...part, style: written }));
  // Of two on the same letters the last is the inner one.
  return { ...inline, covers: nested(style.name === CODE ? [...others, ...added] : [...added, ...others]) };
}

/** `inline` without the style named `name` on `from` to `to`. */
export function withoutStyle(inline: Inline, from: number, to: number, name: string): Inline {
  const covers = inline.covers.flatMap((cover) => (cover.style.name === name ? outside(cover, [{ from, to }]).map((part) => ({ ...cover, ...part })) : [cover]));
  return { ...inline, covers: nested(covers) };
}

/** Whether every letter from `from` to `to` that can have the style has it. */
export function hasStyle(inline: Inline, from: number, to: number, name: string): boolean {
  const own = inline.covers.filter((cover) => cover.style.name === name);
  const free = name === CODE ? outside({ from, to }, drawnIn(inline)) : outside({ from, to }, cutBy(inline, { from, to }).filter((whole) => !own.some((cover) => cover.from <= whole.from && whole.to <= cover.to)));
  const without = free.flatMap((part) => outside(part, own));
  return free.length > 0 && without.every((part) => inline.text.slice(part.from, part.to).trim() === "");
}
