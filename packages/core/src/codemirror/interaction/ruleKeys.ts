/**
 * Backspace and Delete at a line across the page, or one of drawn HTML. Text
 * joined to it would make the dashes or the tags text, so the first press takes the caret onto the line, and
 * the next one takes the line away, as at a table.
 */

import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { closingAt } from "../core/closingHashes";
import { oneLineBlockEdgeAt, oneLineBlockOn } from "../core/drawnWholeLine";
import { textStartFrom } from "../core/textStart";
import { applyDeletion } from "./visibleDelete";
import { visibleCharAfter } from "./visiblePosition";

const isBlank = (text: string): boolean => /^[\s>]*$/.test(text);

function moveTo(view: EditorView, pos: number): true {
  view.dispatch({ selection: EditorSelection.cursor(pos), userEvent: "select", scrollIntoView: true });
  return true;
}

/** Backspace with the caret on a rule; false where an empty line above goes. */
export function backspaceOnRule(view: EditorView): boolean {
  const { state } = view;
  const { head, empty } = state.selection.main;
  const rule = empty ? oneLineBlockEdgeAt(state, head) : null;
  if (!rule) return false;
  if (head === rule.to) return applyDeletion(view, rule.from, rule.to);
  const line = state.doc.lineAt(head);
  const above = line.number > 1 ? state.doc.line(line.number - 1) : null;
  return above !== null && !isBlank(above.text) && moveTo(view, above.to);
}

/** Delete with the caret on a rule, or at the end of the text above one;
 *  false where an empty line below goes. */
export function deleteAtRule(view: EditorView): boolean {
  const { state } = view;
  const { head, empty } = state.selection.main;
  if (!empty) return false;
  const line = state.doc.lineAt(head);
  const below = line.number < state.doc.lines ? state.doc.line(line.number + 1) : null;
  const rule = oneLineBlockEdgeAt(state, head);
  if (rule && head !== rule.to) return applyDeletion(view, rule.from, rule.to);
  if (!below) return false;
  if (rule) return !isBlank(below.text) && moveTo(view, textStartFrom(state, below.from) ?? below.from);
  const next = oneLineBlockOn(state, below);
  const char = visibleCharAfter(view, head);
  const isAtEnd = char === null || char.from >= line.to || closingAt(state, head) !== null;
  return next !== null && isAtEnd && !isBlank(line.text) && moveTo(view, next.from);
}
