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

/** `inline` with `insert` in place of `from` to `to`. The new text has the
 *  styles of the first letter it replaces, or at a caret those of the letter
 *  in front. Two of a kind the edit brings together become one.
 *  `model/InlineEdit.lean` proves the arithmetic. */
export function replaced(inline: Inline, from: number, to: number, insert: string): Inline {
  const shift = insert.length - (to - from);
  const atoms = inline.atoms.filter((atom) => atom.to <= from || atom.from >= to).map((atom) => (atom.from >= to ? { from: atom.from + shift, to: atom.to + shift } : atom));
  const kept: { was: Cover; now: Cover }[] = [];
  for (const was of inline.covers) {
    // Typed over a whole bold word, text is bold.
    const goesOn = insert !== "" && (from < to ? was.from <= from && from < was.to : was.from < from && from <= was.to);
    const start = was.from < from || goesOn ? was.from : Math.max(was.from, to) + shift;
    const end = was.to > to ? was.to + shift : goesOn ? from + insert.length : Math.min(was.to, from);
    if (start >= end) continue;
    // Italic in italic, left with the same letters, is italic.
    const twice = FLANKED.has(was.style.name) && kept.some((outer) => outer.was.style.name === was.style.name && outer.now.from === start && outer.now.to === end && (outer.was.from !== was.from || outer.was.to !== was.to));
    if (twice) continue;
    const isChanged = goesOn || (was.from < to && was.to > from);
    kept.push({ was, now: { style: isChanged && was.style.edited ? was.style.edited : was.style, from: start, to: end } });
  }
  const edited = { text: inline.text.slice(0, from) + insert + inline.text.slice(to), covers: kept.map(({ now }) => now), atoms };
  return from === to ? edited : joinedAt(edited, from + insert.length);
}

/** The text of `a` with that of `b` behind it. */
export function followed(a: Inline, b: Inline): Inline {
  const shift = a.text.length;
  const moved = <T extends { from: number; to: number }>(range: T): T => ({ ...range, from: range.from + shift, to: range.to + shift });
  return { text: a.text + b.text, covers: [...a.covers, ...b.covers.map(moved)], atoms: [...a.atoms, ...b.atoms.map(moved)] };
}

/** The covers that end and start at `seam`, where two of a kind are one. */
function joinedAt(inline: Inline, seam: number): Inline {
  const covers = [...inline.covers];
  for (let i = 0; i < covers.length; i++) {
    const next = covers.findIndex((other, j) => j > i && other.from === seam && covers[i].to === seam && sameStyle(covers[i].style, other.style));
    if (next < 0) continue;
    covers[i] = { ...covers[i], to: covers[next].to };
    covers.splice(next, 1);
  }
  return { ...inline, covers: nested(covers) };
}

/** Outer first; of two that cross, the one that starts later ends early. */
export function nested(covers: readonly Cover[]): Cover[] {
  const open: Cover[] = [];
  return [...covers]
    .map((cover, i) => ({ cover, i }))
    .sort((a, b) => a.cover.from - b.cover.from || b.cover.to - a.cover.to || a.i - b.i)
    .flatMap(({ cover }) => {
      while (open.length && open[open.length - 1].to <= cover.from) open.pop();
      const outer = open[open.length - 1];
      const kept = outer && cover.to > outer.to ? { ...cover, to: outer.to } : cover;
      open.push(kept);
      return [kept];
    });
}
