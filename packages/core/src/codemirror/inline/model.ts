/**
 * Styled text without its markers: the letters, and which of them each style
 * covers. Every edit of styled text is an edit of this. Only `print.ts`
 * writes markers, and only `read.ts` takes them off.
 */

export interface Style {
  /** The syntax node's name, or the scan rule's. */
  readonly name: string;
  /** What opens and closes it, as the note writes it. */
  readonly open: string;
  readonly close: string;
  /** How a half of it is written, where that differs: a half of `[[note]]`
   *  has to name the note. */
  readonly half?: Style;
  /** How it is written once its text changes, where that differs: the text of
   *  `[text][]` is also the name of its address. */
  readonly edited?: Style;
  /** Two that meet stay two: `[[a]]` and `[[b]]` name different notes. */
  readonly alone?: true;
}

/** A style over `from` to `to` of the text; never empty. */
export interface Cover {
  readonly style: Style;
  readonly from: number;
  readonly to: number;
}

export interface Inline {
  /** The source text without the markers of `covers`. */
  readonly text: string;
  /** Outer first. Two either nest or do not meet. */
  readonly covers: readonly Cover[];
  /** Parts a marker cannot stand in: an escape, an image, an address. */
  readonly atoms: readonly { readonly from: number; readonly to: number }[];
}

/** The styles whose markers count only beside certain characters. */
export const FLANKED: ReadonlySet<string> = new Set(["StrongEmphasis", "Emphasis", "Strikethrough"]);

const sameStyle = (a: Style, b: Style): boolean =>
  !a.alone && !b.alone && (a === b || (a.name === b.name && (FLANKED.has(a.name) || a.name === "InlineCode" || (a.open === b.open && a.close === b.close))));

/** A cover before an edit and after it. */
interface Moved {
  readonly was: Cover;
  readonly now: Cover;
}

/** The covers after an edit. Italic in italic, left with the same letters, is
 *  italic: written twice it would be bold. */
const once = (moved: readonly Moved[]): Cover[] =>
  moved
    .filter(({ was, now }, i) => !FLANKED.has(was.style.name) || !moved.slice(0, i).some((outer) => outer.was.style.name === was.style.name && outer.now.from === now.from && outer.now.to === now.to && (outer.was.from !== was.from || outer.was.to !== was.to)))
    .map(({ now }) => now);

/** `inline` with `insert` in place of `from` to `to`. The new text has the
 *  styles of the first letter it replaces, or at a caret those of the letter
 *  in front. Two of a kind the edit brings together become one.
 *  `model/InlineEdit.lean` proves the arithmetic. */
export function replaced(inline: Inline, from: number, to: number, insert: string): Inline {
  const shift = insert.length - (to - from);
  const atoms = inline.atoms.filter((atom) => atom.to <= from || atom.from >= to).map((atom) => (atom.from >= to ? { from: atom.from + shift, to: atom.to + shift } : atom));
  const kept: Moved[] = [];
  for (const was of inline.covers) {
    // Typed over a whole bold word, text is bold.
    const goesOn = insert !== "" && (from < to ? was.from <= from && from < was.to : was.from < from && from <= was.to);
    const start = was.from < from || goesOn ? was.from : Math.max(was.from, to) + shift;
    const end = was.to > to ? was.to + shift : goesOn ? from + insert.length : Math.min(was.to, from);
    if (start >= end) continue;
    const isChanged = goesOn || (was.from < to && was.to > from);
    kept.push({ was, now: { style: isChanged && was.style.edited ? was.style.edited : was.style, from: start, to: end } });
  }
  const edited = { text: inline.text.slice(0, from) + insert + inline.text.slice(to), covers: once(kept), atoms };
  return from === to ? edited : joined(edited, from + insert.length);
}

/** The part of `inline` from `from` to `to`. */
export function part(inline: Inline, from: number, to: number): Inline {
  const inside = <T extends { from: number; to: number }>(range: T): T => ({ ...range, from: Math.max(range.from, from) - from, to: Math.min(range.to, to) - from });
  const covers = inline.covers.filter((cover) => cover.from < to && cover.to > from).map((cover): Moved => {
    const isCut = cover.from < from || cover.to > to;
    return { was: cover, now: { ...inside(cover), style: isCut && cover.style.half ? cover.style.half : cover.style } };
  });
  return { text: inline.text.slice(from, to), covers: once(covers), atoms: inline.atoms.filter((atom) => atom.from >= from && atom.to <= to).map(inside) };
}

/** `inline` with `text` put in at `at`, in the covers for which `takes` is
 *  true where it stands at the end of one. */
export function inserted(inline: Inline, at: number, text: string, takes: (cover: number) => boolean): Inline {
  const covers = inline.covers.map((cover, i) => {
    const isIn = cover.from <= at && at <= cover.to && takes(i);
    const style = isIn && cover.style.edited ? cover.style.edited : cover.style;
    return { style, from: cover.from >= at && !isIn ? cover.from + text.length : cover.from, to: cover.to > at || isIn ? cover.to + text.length : cover.to };
  });
  const atoms = inline.atoms.map((atom) => (atom.from >= at ? { from: atom.from + text.length, to: atom.to + text.length } : atom));
  return { text: inline.text.slice(0, at) + text + inline.text.slice(at), covers, atoms };
}

/** The text of `a` with that of `b` behind it. */
export function followed(a: Inline, b: Inline): Inline {
  const shift = a.text.length;
  const moved = <T extends { from: number; to: number }>(range: T): T => ({ ...range, from: range.from + shift, to: range.to + shift });
  return { text: a.text + b.text, covers: [...a.covers, ...b.covers.map(moved)], atoms: [...a.atoms, ...b.atoms.map(moved)] };
}

/** `inline` with two of a kind that meet as one, everywhere or at `seam`. */
export function joined(inline: Inline, seam?: number): Inline {
  const covers = [...inline.covers];
  for (let i = 0; i < covers.length; i++) {
    const next = covers.findIndex((other, j) => j > i && other.from === covers[i].to && (seam === undefined || other.from === seam) && sameStyle(covers[i].style, other.style));
    if (next < 0) continue;
    covers[i] = { ...covers[i], to: covers[next].to };
    covers.splice(next, 1);
    i -= 1;
  }
  return { ...inline, covers: nested(covers) };
}

/** Outer first. Of two that cross, one is split where the other ends or
 *  starts, so that every letter keeps its styles: a link stays whole. */
export function nested(covers: readonly Cover[]): Cover[] {
  const sorted = [...covers].sort((a, b) => a.from - b.from || b.to - a.to);
  for (let i = 0; i < sorted.length; i++) {
    const outer = sorted[i];
    const j = sorted.findIndex((other, k) => k > i && other.from < outer.to && other.from > outer.from && other.to > outer.to);
    if (j < 0) continue;
    const inner = sorted[j];
    const splits = FLANKED.has(inner.style.name) ? { cover: inner, at: outer.to } : { cover: outer, at: inner.from };
    const { half = splits.cover.style } = splits.cover.style;
    const rest = sorted.filter((cover) => cover !== splits.cover);
    return nested([...rest, { style: half, from: splits.cover.from, to: splits.at }, { style: half, from: splits.at, to: splits.cover.to }]);
  }
  return sorted;
}
