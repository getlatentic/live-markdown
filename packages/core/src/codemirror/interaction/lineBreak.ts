/**
 * A line break in styled text, and the join that undoes it. A break that starts a new block ends every
 * span it stands in: a heading and a list item each hold their own bold, so
 * the first line closes the markers and the next one opens them again. A
 * break inside a paragraph leaves a span that goes on past it as it is.
 */

import type { EditorState } from "@codemirror/state";

import { type InlineSpan, inlineSpan, spansAround } from "../core/inlineSpan";
import { markersHidden } from "../core/markersHidden";
import type { NodeLike } from "../core/paint";
import { treeAt } from "../core/treeAt";

export interface LineBreak {
  /** What the break replaces. */
  from: number;
  to: number;
  /** Written before the break: the markers that close the spans it ends. */
  close: string;
  /** Written after it: the markers that open them again. */
  open: string;
}

const BLANK = /^[ \t]*$/;

/**
 * Where a line break at `pos` must go. At the edge of a span's text it would
 * leave a marker at the end of one line or the start of the next, so it goes
 * outside the span's markers. While the markers show, it goes where it is
 * asked for.
 */
export function lineBreakSite(state: EditorState, pos: number): number {
  if (!markersHidden(state)) return pos;
  for (;;) {
    const spans = spansAround(state, pos);
    const ending = spans.find((span) => BLANK.test(state.sliceDoc(pos, span.textTo)));
    const starting = spans.find((span) => BLANK.test(state.sliceDoc(span.textFrom, pos)));
    if (!ending && !starting) return pos;
    pos = ending ? ending.to : starting!.from;
  }
}

/** The break that replaces `from` to `to`, each already a
 *  {@link lineBreakSite}. `newBlock` when the next line is a block of its own.
 *  While the markers show they are the user's to write. */
export function lineBreakAt(state: EditorState, from: number, to: number, newBlock: boolean): LineBreak {
  if (!markersHidden(state)) return { from, to, close: "", open: "" };
  const ended = spansAround(state, from);
  const begun = from === to ? ended : spansAround(state, to);
  const goesOn = (span: InlineSpan, others: readonly InlineSpan[]) => !newBlock && others.some((other) => other.from === span.from);
  // A space beside a marker, inside it, would make the marker text.
  const before = state.sliceDoc(state.doc.lineAt(from).from, from);
  const after = state.sliceDoc(to, state.doc.lineAt(to).to);
  const close = ended.filter((span) => !goesOn(span, begun)).reverse().map((span) => state.sliceDoc(span.textTo, span.to)).reduce((text, marker) => text + apart(text, before.trimEnd(), marker) + marker, "");
  const open = begun.filter((span) => !goesOn(span, ended)).map((span) => state.sliceDoc(span.from, span.textFrom)).reduceRight((text, marker) => marker + apart(text, marker, after.trimStart()) + text, "");
  return {
    from: close ? from - (before.length - before.trimEnd().length) : from,
    to: open ? to + (after.length - after.trimStart().length) : to,
    close,
    open,
  };
}

/** The space that keeps a code span's backticks from running into a backtick
 *  of its text, which would make one longer marker. None once another marker
 *  is written between them. */
function apart(written: string, before: string, after: string): string {
  return written === "" && before.endsWith("`") && after.startsWith("`") ? " " : "";
}

/** The outermost first: the spans that end at `pos`, or start at it. */
function spansMeeting(state: EditorState, pos: number, side: "from" | "to"): InlineSpan[] {
  const spans: InlineSpan[] = [];
  let node = treeAt(state, pos).resolveInner(pos, side === "to" ? -1 : 1) as unknown as NodeLike | null;
  for (; node; node = node.parent) {
    const span = inlineSpan(state, node);
    if (span) spans.unshift(span);
  }
  return spans.filter((span) => span[side] === pos);
}

/**
 * The deletion of `from` to `to`, widened over the markers it brings
 * together. Bold that ends where bold starts again is one bold text, and the
 * closing and opening markers left between its halves would show.
 */
export function joinedAcross(state: EditorState, { from, to }: { from: number; to: number }): { from: number; to: number } {
  const [before] = spansMeeting(state, from, "to");
  const [after] = spansMeeting(state, to, "from");
  if (!before || !after || before.from === after.from || !sameMarkers(state, before, after)) return { from, to };
  return joinedAcross(state, { from: before.textTo, to: after.textFrom });
}

function sameMarkers(state: EditorState, a: InlineSpan, b: InlineSpan): boolean {
  const markers = (span: InlineSpan) => [span.name, state.sliceDoc(span.from, span.textFrom), state.sliceDoc(span.textTo, span.to)].join("\n");
  return markers(a) === markers(b);
}
