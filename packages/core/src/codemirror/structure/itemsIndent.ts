import type { EditorState, Line } from "@codemirror/state";

import { readSpan } from "./read";

const QUOTES_AND_SPACE = /^((?:[ \t]*> ?)*)[ \t]+$/;

const TYPED = "# x";

/** The indent of an empty line that puts text typed there in an item: it
 *  starts after the line's quote marks. Null where the text would be in none.
 *  The parser puts an empty line in no item, so it is asked with a heading
 *  there: a letter would go on with the paragraph above. */
export function itemsIndent(state: EditorState, line: Line): { from: number; to: number } | null {
  const quotes = QUOTES_AND_SPACE.exec(line.text)?.[1];
  if (quotes === undefined) return null;
  const typed = state.update({ changes: { from: line.to, insert: TYPED }, filter: false }).state;
  const [read] = readSpan(typed, line.number, line.number).lines;
  if (read.containers[read.containers.length - 1]?.kind !== "item" || read.written !== read.containers.length) return null;
  return { from: line.from + quotes.length, to: line.to + TYPED.length - read.text.length };
}
