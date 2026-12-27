/**
 * What the reader sees of a document, read off the drawn page, and what an
 * edit may do to it: no hidden marker comes into view, and no text goes that
 * the edit was not asked to take.
 */

import { EditorView } from "@codemirror/view";

import { textStartFrom } from "../core/textStart";

/** The numbers of the list items a line is in, which are drawn from the
 *  markers: one that shows, and hidden ones that hold the text in its column. A bullet
 *  can stand in front, as in `- 1. a`. */
const NUMBER = /^(?:[\s•]*\d{1,9}[.)])+/;

/** The drawn text of each line, without the drawn bullets and numbers. White
 *  space is left out: a marker's space can be drawn or not. */
export function seenLines(view: EditorView): string[] {
  return [...view.contentDOM.querySelectorAll(".cm-line")].map((line) =>
    (line.textContent ?? "").replace(NUMBER, "").replace(/[•\s\u200b\ufeff]/g, ""),
  );
}

export const seen = (view: EditorView): string => seenLines(view).join("");

/** Whether `part` is `whole` with some characters taken out. */
export function isWithin(part: string, whole: string): boolean {
  let at = 0;
  for (const char of part) {
    at = whole.indexOf(char, at) + 1;
    if (at === 0) return false;
  }
  return true;
}

/** Whether a caret can rest where it is: not inside a hidden range, and not
 *  in front of its line's marker. */
export function caretCanRest(view: EditorView): boolean {
  const { head } = view.state.selection.main;
  let inside = false;
  for (const ranges of view.state.facet(EditorView.atomicRanges)) {
    ranges(view).between(head, head, (from, to) => {
      if (from < head && head < to) inside = true;
    });
  }
  const start = textStartFrom(view.state, head);
  return !inside && (start === null || start === head);
}
