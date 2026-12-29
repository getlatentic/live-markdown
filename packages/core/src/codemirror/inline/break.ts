/**
 * A line break in styled text. One that starts a new block ends every style
 * it stands in: a heading and a list item each hold their own bold. A style
 * goes on past a break inside a paragraph.
 */

import type { ChangeSet, EditorState } from "@codemirror/state";

import { markersHidden } from "../core/markersHidden";
import { sameEnd, sameStart } from "./alike";
import { type Blocks, blocksOf, readsAt } from "./block";
import { checked, hasSigns } from "./checked";
import { seamIn } from "./edit";
import { type Cover, followed, type Inline, part } from "./model";
import { print, settled } from "./print";

export interface LineBreak {
  /** What the break replaces, on the lines it stands on. */
  from: number;
  to: number;
  /** Written in front of the break and behind it. */
  before: string;
  after: string;
  /** Where the text of `after` starts, past the markers. */
  caret: number;
}

/** A break in place of `from` to `to`. `newBlock` when the next line is a
 *  block of its own. While the markers show they are the user's to write. */
export function breakStyled(state: EditorState, from: number, to: number, newBlock: boolean): LineBreak {
  if (!markersHidden(state)) return { from, to, before: "", after: "", caret: 0 };
  const { first, last, left, right } = blocksOf(state, from, to);
  let start = left.offsetOf(from);
  let end = right.offsetOf(to);
  // A space at the end of a cut style would be text the reader cannot see.
  const cutAt = (inline: Inline, at: number) => inline.covers.filter((cover) => cover.from < at && at < cover.to);
  const cut = cutAt(right.inline, end);
  const isCut = cutAt(left.inline, start).length > 0;
  // A style can start right in front of the line's end, with its text on the next.
  const isOpened = newBlock && right.inline.covers.some((cover) => cover.from === end && right.inline.text[end] === "\n");
  if (!isCut && !isOpened && cut.length === 0 && !hasSigns(left.inline) && !hasSigns(right.inline)) return { from, to, before: "", after: "", caret: 0 };
  if (isCut) start = left.inline.text.slice(0, start).trimEnd().length;
  if (cut.length > 0) end += /^[ \t]*/.exec(right.inline.text.slice(end))![0].length;
  const head = part(left.inline, 0, start);
  const tail = startsOnText(part(right.inline, end, right.inline.text.length));

  const readAs = readsAt(state, first, last);
  if (!newBlock && first === last) {
    const goesOn = left.inline.covers.filter((cover, i) => cover.from < start && cover.to > end && !left.spans[i].oneLine);
    const wanted = across(left.inline, start, end, goesOn);
    const whole = checked(wanted, readAs, { lossy: true });
    // Null where the next line would start a block, as code from its `~~~`
    // on: then the styles end here too.
    if (whole) {
      const breakAt = seamIn(wanted, whole.inline, start);
      const above = whole.source.slice(0, whole.before(breakAt));
      return aroundBreak(state, { first, last, from, to }, above, whole.source.slice(above.length + 1), opened(whole.inline, breakAt + 1, cut.length - goesOn.length));
    }
  }
  const above = written(head, readAs);
  const below = written(tail, readAs);
  return aroundBreak(state, { first, last, from, to }, above.source, below.source, opened(below.inline, 0, cut.length));
}

/** The change that ends every style that goes on past the end of one of
 *  `lines`, and starts it again on the line after: what follows is to be a
 *  block of its own. */
export function stylesEndedAfter(state: EditorState, lines: readonly number[]): ChangeSet {
  let changes = state.changes();
  let current = state;
  // The last first: code that goes on over lines then ends on its first, where
  // its backticks open no block.
  for (const number of [...new Set(lines)].sort((a, b) => b - a)) {
    if (number < 1 || number >= state.doc.lines) continue;
    const { to: end } = current.doc.line(number);
    const { from, to, before, after } = breakStyled(current, end, end, true);
    if (from === to && before === "" && after === "") continue;
    const step = current.changes({ from, to, insert: before + after });
    changes = changes.compose(step);
    current = current.update({ changes: step, filter: false }).state;
  }
  return changes;
}

/** A style that goes on past the end of a line starts on the next one, behind
 *  the marks of the quote it is in. */
function startsOnText(inline: Inline): Inline {
  const breaks = /^\s*\n[\s>]*/.exec(inline.text)?.[0].length ?? 0;
  if (breaks === 0) return inline;
  return { ...inline, covers: inline.covers.map((cover) => ({ ...cover, from: Math.max(cover.from, breaks) })).filter((cover) => cover.from < cover.to) };
}

/** The break that leaves `above` and `below` of its blocks, without what
 *  stands there as it is. */
function aroundBreak(state: EditorState, at: Pick<Blocks, "first" | "last"> & { from: number; to: number }, above: string, below: string, caret: number): LineBreak {
  const same = sameStart(above, state.sliceDoc(at.first.from, at.from));
  const kept = sameEnd(below, state.sliceDoc(at.to, at.last.to), below.length - caret);
  return { from: at.first.from + same, to: at.last.to - kept, before: above.slice(same), after: below.slice(0, below.length - kept), caret };
}

/** The text with a break in it that the styles `goesOn` go on past. */
function across(inline: Inline, start: number, end: number, goesOn: readonly Cover[]): Inline {
  const rest = { ...inline, covers: inline.covers.filter((cover) => !goesOn.includes(cover)) };
  const { text, covers, atoms } = followed(followed(part(rest, 0, start), { text: "\n", covers: [], atoms: [] }), part(rest, end, inline.text.length));
  return { text, covers: [...goesOn.map((cover) => ({ ...cover, to: cover.to - end + start + 1 })), ...covers].sort((a, b) => a.from - b.from || b.to - a.to), atoms };
}

const written = (inline: Inline, reads: (source: string) => Inline) => checked(inline, reads, { lossy: true }) ?? { ...print(settled(inline)), inline: settled(inline) };

/** The length of the markers that open the first `count` styles at `at`. */
const opened = (inline: Inline, at: number, count: number): number =>
  inline.covers.filter((cover) => cover.from === at).slice(0, count).reduce((length, { style }) => length + style.open.length, 0);
