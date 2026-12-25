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
  a === b || (a.name === b.name && (FLANKED.has(a.name) || a.name === "InlineCode" || (a.open === b.open && a.close === b.close)));

/** `inline` with `insert` in place of `from` to `to`. The new text has the
 *  styles that cover the place it starts in. Two of a kind the edit brings
 *  together become one. */
export function replaced(inline: Inline, from: number, to: number, insert: string): Inline {
  const shift = insert.length - (to - from);
  const atoms = inline.atoms.filter((atom) => atom.to <= from || atom.from >= to).map((atom) => (atom.from >= to ? { from: atom.from + shift, to: atom.to + shift } : atom));
  const covers: Cover[] = [];
  for (const cover of inline.covers) {
    // Typed over a whole bold word, text is bold.
    const goesOn = insert !== "" && cover.from <= from && (from < cover.to || (from === to && from === cover.to));
    const start = cover.from < from || goesOn ? cover.from : Math.max(cover.from, to) + shift;
    const end = cover.to > to ? cover.to + shift : cover.to > from || goesOn ? (goesOn ? from + insert.length : from) : cover.to;
    // Italic in italic over the same letters is italic.
    const twice = covers.some((other) => FLANKED.has(cover.style.name) && other.style.name === cover.style.name && other.from <= start && end <= other.to);
    if (start < end && !(twice && (start !== cover.from || end !== cover.to))) covers.push({ style: cover.style, from: start, to: end });
  }
  const edited = { text: inline.text.slice(0, from) + insert + inline.text.slice(to), covers, atoms };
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
