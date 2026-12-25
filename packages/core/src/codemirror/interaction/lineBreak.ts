/**
 * A line break in styled text. A break that starts a new block ends every
 * span it stands in: a heading and a list item each hold their own bold, so
 * the first line closes the markers and the next one opens them again. A
 * break inside a paragraph leaves a span that goes on past it as it is.
 */

import type { EditorState } from "@codemirror/state";

import { closeMarker, type InlineSpan, openMarker, spansAround } from "../core/inlineSpan";
import { markersHidden } from "../core/markersHidden";

export interface LineBreak {
  /** What the break replaces. */
  from: number;
  to: number;
  /** Written before the break: the markers that close the spans it ends. */
  close: string;
  /** Written after it: the markers that open them again. */
  open: string;
  /** Markers of the two halves to write anew. `[[note]]` cut in two needs
   *  `[[note|` in front of its first half, `[text][]` needs `][text]` after
   *  its second. */
  renames: readonly Rename[];
}

export interface Rename {
  from: number;
  to: number;
  insert: string;
}

/** `text`, which starts at `at` of the document, with its markers renamed. */
function renamed(text: string, at: number, renames: readonly Rename[]): string {
  return renames.reduceRight(
    (written, { from, to, insert }) => (from < at || to > at + text.length ? written : written.slice(0, from - at) + insert + written.slice(to - at)),
    text,
  );
}

/** The first line of the break `cut`, from the text in front of it, which
 *  ends at `end` of the document. */
export function firstHalf(before: string, end: number, cut: LineBreak): string {
  return cut.close ? renamed(before, end - before.length, cut.renames).trimEnd() + cut.close : before;
}

/** The second line's text, from the text after the break, which starts at
 *  `start` of the document. */
export const secondHalf = (after: string, start: number, cut: LineBreak): string => renamed(after, start, cut.renames);

const BLANK = /^[ \t]*$/;

/**
 * Where a line break at `pos` must go. At the edge of a span's text it would
 * leave a marker at the end of one line or the start of the next, so it goes
 * outside the span's markers, but not out of a span in `staying`. While the
 * markers show, it goes where it is asked for.
 */
export function lineBreakSite(state: EditorState, pos: number, staying: readonly InlineSpan[] = []): number {
  if (!markersHidden(state)) return pos;
  for (;;) {
    const spans = spansAround(state, pos).filter((span) => !staying.some((stays) => stays.from === span.from));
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
  if (!markersHidden(state)) return { from, to, close: "", open: "", renames: [] };
  const ended = spansAround(state, from);
  const begun = from === to ? ended : spansAround(state, to);
  const goesOn = (span: InlineSpan, others: readonly InlineSpan[]) => !newBlock && !span.oneLine && others.some((other) => other.from === span.from);
  // A space beside a marker, inside it, would make the marker text.
  const before = state.sliceDoc(state.doc.lineAt(from).from, from);
  const after = state.sliceDoc(to, state.doc.lineAt(to).to);
  const closing = ended.filter((span) => !goesOn(span, begun)).reverse();
  const opening = begun.filter((span) => !goesOn(span, ended));
  const close = closing.reduce((text, span) => {
    const marker = span.part?.close ?? closeMarker(state, span);
    return text + apart(text, before.trimEnd(), marker) + marker;
  }, "");
  const open = opening.reduceRight((text, span) => {
    const marker = span.part?.open ?? openMarker(state, span);
    return marker + apart(text, marker, after.trimStart()) + text;
  }, "");
  const renames = [
    ...closing.flatMap(({ part, ...span }) => (part && part.open !== openMarker(state, span) ? [{ from: span.from, to: span.textFrom, insert: part.open }] : [])),
    ...opening.flatMap(({ part, ...span }) => (part && part.close !== closeMarker(state, span) ? [{ from: span.textTo, to: span.to, insert: part.close }] : [])),
  ].sort((a, b) => a.from - b.from);
  return {
    from: close ? from - (before.length - before.trimEnd().length) : from,
    close,
    renames,
    to: open ? to + (after.length - after.trimStart().length) : to,
    open,
  };
}

/** The space that keeps a code span's backticks from running into a backtick
 *  of its text, which would make one longer marker. None once another marker
 *  is written between them. */
function apart(written: string, before: string, after: string): string {
  return written === "" && before.endsWith("`") && after.startsWith("`") ? " " : "";
}
