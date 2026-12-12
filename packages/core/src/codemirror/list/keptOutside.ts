/**
 * Shift-Tab at the margin moves an item's text left. The items after it go
 * under it; a line after its list, outside it wherever it stands, would
 * then fall under the text and join the item, so the space after the
 * marker widens to keep it out. An empty item has no space to widen. Tab
 * nesting a list's last item under an item of the list before brings the
 * line after its list under that item's text just as well.
 */

import { countColumn, type EditorState } from "@codemirror/state";

import { type LineChange, TAB } from "./itemLines";

/** What the move does to the item's first line: the column its marker
 *  ends at after it, and the space it leaves after the marker. */
export interface MarkerLine {
  readonly markEnd: number;
  readonly markEndColumn: number;
  readonly textColumn: number;
}

/**
 * The space after the marker of an item whose list ends at `listEnd`,
 * rewritten so its text starts past the first line after the list, where the move would take
 * the text to that line or past it: the change and how far the text moves.
 * Null where no line needs it; `blocked` where the space would have to
 * pass four columns, which would make the text code, or the text is code
 * already, so the item stays.
 */
export function spaceKeepingOut(state: EditorState, listEnd: number, line: MarkerLine, oldText: number): { change: LineChange; shift: number } | "blocked" | null {
  const after = columnAfter(state, listEnd);
  if (after === null || after < line.textColumn) return null;
  const marked = state.doc.lineAt(line.markEnd);
  const end = line.markEnd - marked.from;
  const space = /^[ \t]*/.exec(marked.text.slice(end))![0];
  // Code on the marker line starts one past the marker, whatever the space.
  if (countColumn(marked.text, TAB, end + space.length) - countColumn(marked.text, TAB, end) > 4) return "blocked";
  const spaces = after + 1 - line.markEndColumn;
  if (spaces > 4) return "blocked";
  return { change: { from: line.markEnd, to: line.markEnd + space.length, insert: " ".repeat(spaces) }, shift: after + 1 - oldText };
}

/** The column the text of the first non-blank line after `pos`'s line
 *  starts at, or null at the end of the document. */
function columnAfter(state: EditorState, pos: number): number | null {
  for (let n = state.doc.lineAt(pos).number + 1; n <= state.doc.lines; n++) {
    const text = state.doc.line(n).text;
    if (text.trim() === "") continue;
    return countColumn(text, TAB, /^[ \t]*/.exec(text)![0].length);
  }
  return null;
}

/** Whether the first line with text after the list ending at `listEnd`,
 *  outside it, would join an empty item whose text moves to `newText`:
 *  past its marker alone, no space keeps it out. An empty line right
 *  after the item ends it where it is the list's `last` item. */
export function joinsEmptyItem(state: EditorState, listEnd: number, newText: number, last: boolean): boolean {
  const next = state.doc.lineAt(listEnd).number + 1;
  if (next > state.doc.lines || (last && state.doc.line(next).text.trim() === "")) return false;
  const after = columnAfter(state, listEnd);
  return after !== null && after >= newText;
}

/** Whether the first line with text after the list ending at `listEnd`
 *  stands at `column` or past it, counted from its quote's content: under
 *  the text of an item it now follows, it would join that item. */
export function joinsAfterList(state: EditorState, listEnd: number, column: number): boolean {
  for (let n = state.doc.lineAt(listEnd).number + 1; n <= state.doc.lines; n++) {
    const text = state.doc.line(n).text;
    const quotes = /^(?:[ \t]*>[ \t]?)*/.exec(text)![0];
    if (text.slice(quotes.length).trim() === "") continue;
    const indent = /^[ \t]*/.exec(text.slice(quotes.length))![0];
    return countColumn(text, TAB, quotes.length + indent.length) - countColumn(text, TAB, quotes.length) >= column;
  }
  return false;
}

