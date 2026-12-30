/**
 * The cell being typed in: its text, and its place followed through what other
 * edits do to its table. When another edit changes the same cell, the text
 * typed here takes that change in at once, so there is one text to write.
 */

import { type ChangeDesc, ChangeSet, type EditorState, Text } from "@codemirror/state";
import type { ViewUpdate } from "@codemirror/view";

import { textChange, type TextChange } from "../core/textDiff";
import { cellAt, rowCount } from "../table/tableCellNav";
import { modelAt, tablesIn } from "../table/tableGeometry";
import type { TableModel } from "../table/tableModel";
import type { CellRef } from "./cellEditingSurface";
import { escapePipes, unescapePipes } from "./cellText";

export class EditedCell {
  /** What is typed, unescaped. */
  text: string;
  /** What undo in the cell goes back to. */
  original: string;
  /** The text of the cell in the note. */
  private known: string;
  /** The state that the last {@link write} was for. */
  private writtenIn: EditorState | null = null;

  private constructor(
    public tableFrom: number,
    public ref: CellRef,
    cell: { from: number; to: number },
    public caret: number,
    state: EditorState,
  ) {
    this.known = noteText(state, cell);
    this.text = this.known;
    this.original = this.known;
    this.caret = Math.min(caret, this.text.length);
  }

  static at(state: EditorState, tableFrom: number, ref: CellRef, caret: number): EditedCell | null {
    const model = modelAt(state, tableFrom);
    const cell = model && cellAt(model, ref.row, ref.col);
    return cell ? new EditedCell(tableFrom, ref, cell, caret, state) : null;
  }

  /** Follows the cell through an edit. False when it is gone, or cannot be told
   *  from another: what is typed must never go in another cell. */
  follow(update: Pick<ViewUpdate, "changes" | "startState" | "state">): boolean {
    const { changes, startState, state } = update;
    if (startState === this.writtenIn) return true;
    const old = modelAt(startState, this.tableFrom);
    const cell = old && cellAt(old, this.ref.row, this.ref.col);
    if (!cell) return false;
    const before = { state: startState, model: old };
    const left = isLeftInPlace(changes, before, cell) ? cellAtPlace(state, placeNow(changes, startState, cell.from)) : null;
    const place = left && isColumnLeft(this.ref, before, { state, model: left.model }) ? left : cellAgain(changes, this.ref, before, state);
    const now = place && cellAt(place.model, place.ref.row, place.ref.col);
    if (!now) return false;
    this.tableFrom = place.model.from;
    this.ref = place.ref;
    this.takeIn(noteText(state, now));
    return true;
  }

  /** What puts the typed text in the cell, or null when the cell has it. It is
   *  to be the next edit of `state`. */
  write(state: EditorState): TextChange | null {
    // A cell is one line of the note.
    const typed = withoutEnds(this.text.replace(/\r?\n/g, " "));
    const model = modelAt(state, this.tableFrom);
    const cell = model && cellAt(model, this.ref.row, this.ref.col);
    if (!cell || typed === withoutEnds(this.known)) return null;
    this.known = typed;
    const inNote = typed === "" ? emptyCell(state, cell) : cellSource(typed);
    const change = textChange(state.sliceDoc(cell.from, cell.to), inNote);
    this.writtenIn = state;
    return change && { ...change, from: cell.from + change.from, to: cell.from + change.to };
  }

  /** Where the caret is in the note, once the text is written there. */
  caretInNote(state: EditorState): number | null {
    const model = modelAt(state, this.tableFrom);
    const cell = model && cellAt(model, this.ref.row, this.ref.col);
    if (!cell) return null;
    const leading = (text: string): number => text.length - text.trimStart().length;
    // Spaces typed in front of the text are not written.
    const left = Math.max(0, leading(this.text) - leading(state.sliceDoc(cell.from, cell.to)));
    return Math.min(cell.from + escapePipes(this.text.slice(left, Math.max(left, this.caret))).length, cell.to);
  }

  private takeIn(theirs: string): void {
    const change = textChange(withoutEnds(this.known), withoutEnds(theirs));
    if (!change) return;
    const before = this.known;
    const changes = ChangeSet.of(change, before.length);
    const onto = (mine: string): ChangeSet => changes.map(ChangeSet.of(textChange(before, mine) ?? [], before.length));
    const apply = (mine: string): string => onto(mine).apply(Text.of([mine])).toString();
    this.caret = onto(this.text).mapPos(this.caret, -1);
    this.text = apply(this.text);
    this.original = apply(this.original);
    this.known = theirs;
  }
}

/** The cell `pos` of the note is in, and the caret in its text for it. */
export function cellCaretAt(state: EditorState, pos: number): { tableFrom: number; ref: CellRef; caret: number } | null {
  const place = cellAtPlace(state, pos);
  const cell = place && cellAt(place.model, place.ref.row, place.ref.col);
  if (!place || !cell) return null;
  const end = Math.max(cell.from, Math.min(pos, cell.to));
  return { tableFrom: place.model.from, ref: place.ref, caret: unescapePipes(state.sliceDoc(cell.from, end)).length };
}

/** Spaces at the ends of a cell are not part of its text. */
const withoutEnds = (text: string): string => text.replace(/^[ \t]+|[ \t]+$/g, "");

const noteText = (state: EditorState, cell: { from: number; to: number }): string => unescapePipes(state.sliceDoc(cell.from, cell.to));

interface Table {
  state: EditorState;
  model: TableModel;
}

interface Place {
  model: TableModel;
  ref: CellRef;
}

/** Whether nothing in the cell's line changed but text in the cell itself. A
 *  line put in above it or below it is none of its own. With another change in
 *  the table, a new text in the cell may be that of a row that took its place. */
function isLeftInPlace(changes: ChangeSet, { state, model }: Table, cell: { from: number; to: number }): boolean {
  const line = state.doc.lineAt(cell.from);
  let isLeft = true;
  let isTextNew = false;
  let isMoreNew = false;
  changes.iterChanges((from, to, _fromNow, _toNow, insert) => {
    const text = insert.toString();
    const isLineBeside = from === to && ((from === line.to && text.startsWith("\n")) || (from === line.from && text.endsWith("\n")));
    if (to < line.from || from > line.to || isLineBeside) {
      // A row put in at the end is behind the last line break.
      isMoreNew ||= to >= model.from && from <= model.to + 1;
      return;
    }
    isTextNew = true;
    const isInCell = from >= cell.from && to <= cell.to && insert.lines === 1 && !text.includes("|");
    if (!isInCell) isLeft = false;
  });
  return isLeft && !(isTextNew && isMoreNew);
}

/** Where the cell at `from` is, its line being {@link isLeftInPlace}: after what
 *  is put in right in front of its line. */
function placeNow(changes: ChangeDesc, before: EditorState, from: number): number {
  return from === before.doc.lineAt(from).from ? changes.mapPos(from, 1) : changes.mapPos(from, -1);
}

/** Whether the columns are the same ones: at most one has a new title. */
function isColumnLeft(ref: CellRef, old: Table, now: Table): boolean {
  if (ref.row === 0) return true;
  return isSameHeader(titles(old), titles(now));
}

const isSameHeader = (old: string[], now: string[]): boolean => old.length === now.length && old.filter((title, col) => title !== now[col]).length <= 1;

/** The cell `at` is in, or beside with only spaces between. */
function cellAtPlace(state: EditorState, at: number): Place | null {
  const model = modelAt(state, at);
  if (!model) return null;
  for (let row = 0; row < rowCount(model); row++) {
    for (let col = 0; col < model.data.header.length; col++) {
      const cell = cellAt(model, row, col);
      if (!cell) continue;
      const between = at < cell.from ? state.sliceDoc(at, cell.from) : state.sliceDoc(Math.min(at, cell.to), at);
      if (withoutEnds(between) === "") return { model, ref: { row, col } };
    }
  }
  return null;
}

/** The cell at `ref` of `old`, found by what the tables say where that one was:
 *  more of its line changed than its own text. Null when it could be two. */
function cellAgain(changes: ChangeDesc, ref: CellRef, old: Table, state: EditorState): Place | null {
  let { from, to } = old.model;
  changes.iterChangedRanges((start, end) => {
    if (end <= old.model.from || start >= old.model.to) return;
    from = Math.min(from, start);
    to = Math.max(to, end);
  });
  const before = cellTexts(old);
  const [tables, tablesNow] = [tablesIn(old.state, from, to), tablesIn(state, changes.mapPos(from, -1), changes.mapPos(to, 1))];
  const isAlike = (model: TableModel): boolean => model.from !== old.model.from && sameTexts(before[0], titles({ state: old.state, model }));
  if (tables.some(isAlike)) return null;
  // Of several tables written anew, each is the one in its turn.
  const turn = tables.findIndex((model) => model.from === old.model.from);
  if (tables.length > 1 && tables.length !== tablesNow.length) return null;
  const places = (tables.length > 1 ? [tablesNow[turn]] : tablesNow).flatMap((model) => {
    const again = sameCell(ref, before, cellTexts({ state, model }));
    return again ? [{ model, ref: again }] : [];
  });
  return places.length === 1 ? places[0] : null;
}

/** The cell at `ref` of `old` in `now`. Its column is known by the header. Its
 *  row is the one with all the same texts, or the same one of a column that did
 *  not change, or the one that changed where all the other rows stayed. */
function sameCell(ref: CellRef, old: string[][], now: string[][]): CellRef | null {
  const areColumnsLeft = isSameHeader(old[0], now[0]);
  const columns = old[0].map((title, col) => (areColumnsLeft ? col : placeOfOnly(title, old[0], now[0])));
  const col = columns[ref.col];
  if (col === null) return null;
  const isKnownByTitle = areColumnsLeft || old[0][ref.col] !== "";
  if (!isKnownByTitle && !isSameBody(old.map((texts) => texts[ref.col]), now.map((texts) => texts[col]))) return null;
  const kept = columns.flatMap((there, here) => (there === null ? [] : [{ here, there }]));
  const rowsOf = (texts: string[][], side: "here" | "there"): string[][] => texts.map((row) => kept.map((column) => row[column[side]]));
  const own = kept.findIndex(({ here }) => here === ref.col);
  const row = ref.row === 0 ? 0 : sameRow(ref.row, own, rowsOf(old, "here"), rowsOf(now, "there"), areColumnsLeft);
  if (row === null) return null;
  const again = { row, col };
  return isTextElsewhere(old[ref.row][ref.col], old, now, again) ? null : again;
}

/** Whether a column has the same texts under its title, and has any. */
const isSameBody = (old: string[], now: string[]): boolean => sameTexts(old.slice(1), now.slice(1)) && old.slice(1).some((text) => text !== "");

/** The place in `now` of the row at `row` of `old`. `own` is the column of the
 *  cell. */
function sameRow(row: number, own: number, old: string[][], now: string[][], areColumnsLeft: boolean): number | null {
  const isEveryRowLeft = old.length === now.length && old.every((texts, at) => sameTexts(texts, now[at]));
  if (isEveryRowLeft) return row;
  const isBlank = old[row].every((text) => text === "");
  const whole = isBlank ? null : placeOf(JSON.stringify(old[row]), old.map(asOne), now.map(asOne));
  if (whole !== null) return whole;
  const column = (texts: string[][]): string[] => texts.slice(1).map((cells) => cells[own]);
  if (sameTexts(column(old), column(now)) && placeOf(old[row][own], column(old), column(now)) !== null) return row;
  const shorter = Math.min(old.length, now.length);
  let above = 0;
  while (above < Math.min(row, shorter) && sameTexts(old[above], now[above])) above++;
  let below = 0;
  while (below < Math.min(old.length - 1 - row, shorter - above) && sameTexts(old[old.length - 1 - below], now[now.length - 1 - below])) below++;
  if (above + below !== old.length - 1) return null;
  const changed = now.slice(above, now.length - below);
  if (changed.length === 1 && areColumnsLeft) return above;
  // Rows came in beside it.
  const beside = (texts: string[]): string[] => texts.filter((_, col) => col !== own);
  const alike = (isAlike: (texts: string[]) => boolean): number[] => changed.flatMap((texts, at) => (isAlike(texts) ? [at] : []));
  const places = [
    isBlank && !areColumnsLeft ? [] : alike((texts) => sameTexts(texts, old[row])),
    old[row][own] === "" ? [] : alike((texts) => texts[own] === old[row][own]),
    beside(old[row]).every((text) => text === "") ? [] : alike((texts) => sameTexts(beside(texts), beside(old[row]))),
  ].filter((found) => found.length > 0);
  const [first] = places;
  return first && places.every((found) => found.length === 1 && found[0] === first[0]) ? above + first[0] : null;
}

const asOne = (texts: string[]): string => JSON.stringify(texts);

/** Whether a text that is once in the table, before and after, is now in
 *  another cell than `ref`. */
function isTextElsewhere(text: string, old: string[][], now: string[][], ref: CellRef): boolean {
  const place = placeOf(text, old.flat(), now.flat());
  return place !== null && place !== ref.row * now[0].length + ref.col;
}

/** Where `text` is in `now`, when it is once in each. No text says nothing. */
const placeOf = (text: string, old: string[], now: string[]): number | null => (text === "" ? null : placeOfOnly(text, old, now));

/** The same, where the only one without a text is known by that. */
function placeOfOnly(text: string, old: string[], now: string[]): number | null {
  const isOnce = (texts: string[]): boolean => texts.includes(text) && texts.indexOf(text) === texts.lastIndexOf(text);
  return isOnce(old) && isOnce(now) ? now.indexOf(text) : null;
}

const sameTexts = (a: string[], b: string[]): boolean => a.length === b.length && a.every((text, index) => text === b[index]);

const rowTexts = ({ state, model }: Table, row: number): string[] =>
  model.data.header.map((_, col) => {
    const cell = cellAt(model, row, col);
    return cell ? withoutEnds(noteText(state, cell)) : "";
  });

const titles = (table: Table): string[] => rowTexts(table, 0);

/** The text of every cell, row by row. */
const cellTexts = (table: Table): string[][] => Array.from({ length: rowCount(table.model) }, (_, row) => rowTexts(table, row));

/** A "\\" at the end would take the pipe behind it for text. */
const cellSource = (text: string): string => escapePipes(text) + (/(^|[^\\])(\\\\)*\\$/.test(text) ? " " : "");

/** What an empty cell is written as. At the end of a row with no pipe there, it
 *  takes one: with nothing beside it the row would be a cell short. */
function emptyCell(state: EditorState, { from, to }: { from: number; to: number }): string {
  const line = state.doc.lineAt(from);
  const hasPipe = (text: string): boolean => text.includes("|");
  if (!hasPipe(state.sliceDoc(line.from, from))) return "| ";
  return hasPipe(state.sliceDoc(to, line.to)) ? "" : " |";
}
