/**
 * Taking text out, or putting other text in its place, for every delete, cut,
 * drop, and text typed or pasted over a selection.
 */

import type { EditorState } from "@codemirror/state";

import { closeMarker, inText, openMarker, spansTouching, type InlineSpan } from "../core/inlineSpan";
import { markersHidden } from "../core/markersHidden";

export { replaceStyled as removal } from "../inline/edit";

/** `from` to `to` as markdown of its own: a span it cuts through is opened
 *  and closed in it. */
export function excerpt(state: EditorState, from: number, to: number): string {
  if (!markersHidden(state)) return state.sliceDoc(from, to);
  const inside = (span: InlineSpan) => inText(span, from) && inText(span, to);
  const open = spansTouching(state, from).filter((span) => inText(span, from) && !inside(span)).map((span) => openMarker(state, span));
  const close = spansTouching(state, to).filter((span) => inText(span, to) && !inside(span)).reverse().map((span) => span.part?.close ?? closeMarker(state, span));
  return open.join("") + state.sliceDoc(from, to) + close.join("");
}

