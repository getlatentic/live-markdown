/** Where a line break may stand in styled text. `inline/break.ts` makes it. */

import type { EditorState } from "@codemirror/state";

import { type InlineSpan, spansAround } from "../core/inlineSpan";
import { markersHidden } from "../core/markersHidden";
import { drawnWhole } from "../inline/read";

const BLANK = /^[ \t]*$/;

/**
 * Where a line break at `pos` must go. At the edge of a span's text it would
 * leave a marker at the end of one line or the start of the next, so it goes
 * outside the span's markers, but not out of a span in `staying`. In a
 * footnote or a formula, which are drawn whole, it goes behind it. While the
 * markers show, it goes where it is asked for.
 */
export function lineBreakSite(state: EditorState, pos: number, staying: readonly InlineSpan[] = []): number {
  if (!markersHidden(state)) return pos;
  const line = state.doc.lineAt(pos);
  pos = drawnWhole(state, line.from, line.to).find((whole) => whole.from < pos && pos < whole.to)?.to ?? pos;
  for (;;) {
    const spans = spansAround(state, pos).filter((span) => !staying.some((stays) => stays.from === span.from));
    const ending = spans.find((span) => BLANK.test(state.sliceDoc(pos, span.textTo)));
    const starting = spans.find((span) => BLANK.test(state.sliceDoc(span.textFrom, pos)));
    if (!ending && !starting) return pos;
    pos = ending ? ending.to : starting!.from;
  }
}
