/**
 * Blocks pasted over whole blocks, as over a selected note: no line is left
 * whose marker could stay, so the paste replaces them, markers and all. The
 * line breaks after the last block stay, and an empty line keeps text on
 * either side out of the paste.
 */

import { language } from "@codemirror/language";
import { EditorState, type Text } from "@codemirror/state";

import { treeAt } from "../core/treeAt";
import type { Edited } from "./settle";

/** A number of four digits that starts a line of text, as a year does. */
const LONG_NUMBER = /^\d{4}/;

/** The paste of `inserted` over `from`–`to`; null where the selection is not
 *  whole top-level blocks or the paste is text for the line it starts on. */
export function pasteOverBlocks(state: EditorState, from: number, to: number, inserted: Text): Edited | null {
  const end = blocksEnd(state, from, to);
  if (end === null) return null;
  const isOneLine = state.doc.lineAt(from).to >= end;
  if ((isOneLine || inserted.lines === 1) && startsAsText(state, inserted)) return null;
  const written = inserted.toString();
  const text = end < to ? written.replace(/\n+$/, "") : written;
  const changes = (insert: string) => state.changes({ from, to: end, insert });
  const isApart = (insert: string, at: number) => startsBlock(state.update({ changes: changes(insert) }).state, at);
  const above = isApart(text, from) ? "" : "\n";
  const caret = from + above.length + text.length;
  const below = text.endsWith("\n") || isApart(above + text, caret + 1) ? "" : "\n";
  return { changes: changes(above + text + below), caret };
}

/** Whether the paste starts with a line of text, which a line's marker can
 *  stand in front of. */
function startsAsText(state: EditorState, inserted: Text): boolean {
  if (LONG_NUMBER.test(inserted.line(1).text)) return true;
  const grammar = state.facet(language);
  const note = EditorState.create({ doc: inserted, extensions: grammar ? grammar.extension : [] });
  return treeAt(note, 0).topNode.firstChild?.name === "Paragraph";
}

/** Whether the line at `at` starts a block or an item, so that the block
 *  above did not take it in. An empty line, and the note's end, do too. */
function startsBlock(state: EditorState, at: number): boolean {
  if (at >= state.doc.length) return true;
  const line = state.doc.lineAt(at);
  const start = line.from + line.text.search(/\S/);
  if (line.text.trim() === "") return true;
  const tree = treeAt(state, line.to);
  if (tree.topNode.childAfter(start)?.from === start) return true;
  for (let node = tree.resolveInner(start, 1); node.parent; node = node.parent) if (node.name === "ListItem" && node.from === start) return true;
  return false;
}

/** Where the last of the top-level blocks `from`–`to` covers ends; null where
 *  it covers part of one. */
function blocksEnd(state: EditorState, from: number, to: number): number | null {
  if (from === 0 && to === state.doc.length) return to;
  if (state.doc.lineAt(from).from !== from) return null;
  const { topNode } = treeAt(state, to);
  const last = topNode.childBefore(to);
  return topNode.childAfter(from)?.from === from && last && last.to <= to ? last.to : null;
}
