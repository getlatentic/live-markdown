/**
 * The lines of a document that can hold math, kept up to date edit by edit.
 *
 * Whether a line can hold math depends on its text alone: a lone `$$`, a
 * `$$ … $$` filling it, or a `$ … $` pair in it. Whether it does also depends
 * on the tree (a `$` in code is literal), and that can change on lines no
 * edit touched: a backtick typed in a paragraph moves code spans anywhere in
 * it. Keeping these lines lets a reader look at them alone, so a key in a long
 * paragraph without math reads the line it is on, not the paragraph.
 */
import { type Range, RangeSet, RangeValue, type Text, type Transaction } from "@codemirror/state";

export const INLINE_MATH_RE = /(?<![\\$])\$(?!\s)([^\n$]+?)(?<!\s)\$(?!\d)/g;

/** `$$ … $$` filling a line: display math on one line. */
export const DISPLAY_LINE_RE = /^\$\$(.+)\$\$\s*$/;

/** A lone `$$` line opens or closes a block of display math. */
export const isLoneMark = (text: string): boolean => text.trim() === "$$";

function holdsMath(text: string): boolean {
  if (!text.includes("$")) return false;
  if (isLoneMark(text) || DISPLAY_LINE_RE.test(text)) return true;
  INLINE_MATH_RE.lastIndex = 0;
  return INLINE_MATH_RE.test(text);
}

class MathLine extends RangeValue {}
const mathLine = new MathLine();

export type MathLines = RangeSet<MathLine>;

/** The lines from the one holding `from` to the one holding `to` that can
 *  hold math. */
function scan(doc: Text, from: number, to: number): Range<MathLine>[] {
  const found: Range<MathLine>[] = [];
  const first = doc.lineAt(from);
  let pos = first.from;
  for (const lines = doc.iterLines(first.number, doc.lineAt(to).number + 1); !lines.next().done; pos += lines.value.length + 1) {
    if (holdsMath(lines.value)) found.push(mathLine.range(pos, pos + lines.value.length));
  }
  return found;
}

/** The lines of `doc` that can hold math. */
export const mathLinesOf = (doc: Text): MathLines => RangeSet.of(scan(doc, 0, doc.length));

/** `lines` after `tr`: the lines its changes touch are looked at again, and
 *  the rest move with the text. */
export function mathLinesAfter(lines: MathLines, tr: Transaction): MathLines {
  if (!tr.docChanged) return lines;
  const doc = tr.state.doc;
  let next = lines.map(tr.changes);
  tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    const from = doc.lineAt(fromB).from;
    const to = doc.lineAt(toB).to;
    next = next.update({ filterFrom: from, filterTo: to, filter: (lineFrom, lineTo) => lineTo < from || lineFrom > to, add: scan(doc, from, to), sort: true });
  });
  return next;
}
