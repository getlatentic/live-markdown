/**
 * The wall behind every table guard. A deletion that joins lines can make
 * text one more row of a table, cut its header off, or merge two tables,
 * and the shapes that do it are many: an empty line keeping a quote mark,
 * a list marker in front of a header, a selection ending in a gap. Rather
 * than know them all, the deletion is tried on the state, and the tables
 * near it are read again.
 */

import type { EditorState } from "@codemirror/state";

import { treeAt } from "../core/treeAt";

type Range = { from: number; to: number };
/** A deletion, or a replacement, as one change of an edit. */
type Change = Range & { insert?: string };

/** The tables whose source meets `from`–`to`. */
function tablesMeeting(state: EditorState, from: number, to: number): Range[] {
  const tables: Range[] = [];
  treeAt(state, to).iterate({
    from,
    to,
    enter: (node) => {
      if (node.name !== "Table") return true;
      tables.push({ from: node.from, to: node.to });
      return false;
    },
  });
  return tables;
}

/** The line `step` lines from the one `pos` is on, or that line at the
 *  document's edge. */
function lineNear(state: EditorState, pos: number, step: 1 | -1) {
  const line = state.doc.lineAt(pos);
  const number = Math.min(Math.max(line.number + step, 1), state.doc.lines);
  return state.doc.line(number);
}

/**
 * Making the changes `ranges`, deletions or replacements in order, leaves
 * a table on their lines, or on the line either side, with other rows
 * than it had, or no longer a table. A table can end on the line above an
 * edit and gain a row, or start on the line below and lose its header.
 * Tables further away are not read: an edit that changes them, by taking
 * a closing fence or a list marker, changes every line it reaches, as
 * typing would. The edit is tried only when a table meets those lines.
 */
export function editChangesTable(state: EditorState, ranges: readonly Change[]): boolean {
  const first = state.doc.lineAt(ranges[0].from);
  const last = state.doc.lineAt(ranges[ranges.length - 1].to);
  const from = lineNear(state, first.from, -1).from;
  const to = lineNear(state, last.to, 1).to;
  const kept = tablesMeeting(state, from, to).filter((table) => !ranges.some((range) => range.from <= table.from && table.to <= range.to));
  // Within one line outside every table, the deletion edits that line.
  const editsOneLine = first.number === last.number &&!kept.some((table) => table.from <= first.to && first.from <= table.to);
  if (kept.length === 0 || editsOneLine) return false;
  const changes = state.changes(ranges.map((range) => ({ from: range.from, to: range.to, insert: range.insert ?? "" })));
  const after = state.update({ changes }).state;
  const now = tablesMeeting(after, changes.mapPos(from, -1), changes.mapPos(to, 1));
  const oneLine = first.number === last.number;
  return kept.some((table) => !now.some((found) => keepsShape(after, found, changes.mapPos(table.from, 1), changes.mapPos(table.to, -1), oneLine)));
}

/** `found` is the table that stood at `from`–`to`. It may end early where a
 *  deletion in one line emptied a row, or where the rows it lost were all
 *  emptied. */
function keepsShape(state: EditorState, found: Range, from: number, to: number, oneLine: boolean): boolean {
  return found.from === from && found.to <= to && (oneLine || state.sliceDoc(found.to, to).trim() === "");
}
