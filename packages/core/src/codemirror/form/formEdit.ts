/** Writes a changed form into the note, as the smallest change of its text. */

import { type EditorState, Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

export interface FormBlock {
  readonly from: number;
  readonly to: number;
}

/** The text between the lines of backticks, each with its line break. */
function bodyOf(state: EditorState, { from, to }: FormBlock): { from: number; text: string } {
  const start = state.doc.lineAt(from).to;
  return { from: start, text: state.doc.sliceString(start, state.doc.lineAt(to).from) };
}

export const formSource = (state: EditorState, block: FormBlock): string => bodyOf(state, block).text.slice(1, -1);

function sameLength(a: string, b: string, max: number, at: (text: string, i: number) => string): number {
  let same = 0;
  while (same < max && at(a, same) === at(b, same)) same++;
  return same;
}

export function writeForm(view: EditorView, block: FormBlock, source: string, userEvent: string): void {
  const { from, text } = bodyOf(view.state, block);
  const written = source === "" ? "\n" : `\n${source}\n`;
  if (written === text) return;
  const shorter = Math.min(written.length, text.length);
  const start = sameLength(text, written, shorter, (all, i) => all[i]);
  const end = sameLength(text, written, shorter - start, (all, i) => all[all.length - 1 - i]);
  view.dispatch({
    changes: { from: from + start, to: from + text.length - end, insert: Text.of(written.slice(start, written.length - end).split("\n")) },
    userEvent,
    // The guards of typed text are about the caret, which is not here.
    filter: false,
  });
}
