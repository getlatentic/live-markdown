/**
 * What each action of the line-key table does. An action edits the caret's
 * line and its neighbour, and returns whether it applied; `false` passes the
 * key to the next action the table names, then to the bindings below it.
 */

import { ChangeSet, EditorSelection, type ChangeSpec, type EditorState, type Line } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { fenceBackspaceGuard } from "../code/fenceDeleteGuards";
import { backspaceAtItem, type Unmark } from "../structure/backspaceAtItem";
import { enterInItem } from "../structure/enterInItem";
import { itemsIndent } from "../structure/itemsIndent";
import { settledKeyEdit, withListNumbers } from "../structure/listNumbersAfter";

import { blockPrefixEnd, headingTextEnd, lineStructure, type LineStructure, paragraphContainerAbove, splitPoint } from "../core/lineStructure";
import { treeAt } from "../core/treeAt";
import { breakStyled, stylesEndedAfter } from "../inline/break";
import { deletedRange, selectedTextFrom } from "../interaction/selectedText";
import { applyDeletion, deleteAcross, deleteAfter, deleteBefore, joinAfterBareMarker, parkAtRule, tableBefore, tableDeleteStep } from "../interaction/visibleDelete";
import { type ItemNode, itemBefore, itemMarkedAt } from "../list/itemNumbers";
import { indentListItem, outdentListItem } from "../list/listIndent";
import { closingGapBreaksTable, tableStartingOn } from "../table/tableJoinGuard";
import { selectionBreaksTable } from "../table/selectionTableGuard";
import { editChangesTable } from "../table/tableExtent";
import type { Action } from "./table";

/** The caret and its line, as an action receives them. With a selection,
 *  `pos` is where it starts and `line` is the line it starts on. */
export interface Press {
  pos: number;
  /** Where the selection ends; `pos` for a caret. */
  to: number;
  line: Line;
  structure: LineStructure;
  /** The marker just typed at the start of the line's text, for a typed-marker key. */
  typed?: string;
}

type Run = (view: EditorView, press: Press) => boolean;

function edit(view: EditorView, changes: ChangeSpec, caret: number, userEvent: string): boolean {
  view.dispatch({ changes, selection: EditorSelection.cursor(caret), userEvent, scrollIntoView: true });
  return true;
}

/** Nothing goes that would change a table it does not take whole. */
const erase = (view: EditorView, change: { from: number; to: number; insert?: string }, caret: number): boolean =>
  editChangesTable(view.state, [change]) || edit(view, change, caret, "delete.backward");
const enter = (view: EditorView, changes: ChangeSpec, caret: number): boolean => edit(view, changes, caret, "input");

const removeMarker: Run = (view, { line, structure }) => {
  const { list } = structure;
  if (list) return unmark(view, line, list.markFrom, list.markTo, "remove");
  const mark = structure.heading;
  return mark ? erase(view, { from: mark.markFrom, to: mark.markTo }, mark.markFrom) : false;
};

const markerToIndent: Run = (view, { line, structure }) => {
  const { list } = structure;
  if (!list) return false;
  const how = afterParentMarker(view.state, line, list.markFrom) ? "remove" : "indent";
  return unmark(view, line, list.markFrom, list.markTo, how);
};

/** The item's marker becomes indentation or goes. Where that would change
 *  how another line reads, or a table, taking it does nothing; indenting
 *  passes the key on. */
function unmark(view: EditorView, line: Line, markFrom: number, markTo: number, how: Unmark): boolean {
  const { state } = view;
  const edited = backspaceAtItem(state, line, markFrom, markTo, how);
  if (!edited) return how === "remove";
  const ranges: { from: number; to: number; insert: string }[] = [];
  edited.changes.iterChanges((from, to, _fromB, _toB, insert) => ranges.push({ from, to, insert: insert.toString() }));
  if (editChangesTable(state, ranges)) return true;
  return edit(view, edited.changes, edited.caret, "delete.backward");
}

/** The item's further line goes to the margin, or to its quote marks; where that would change how
 *  a line after it reads, the key does nothing. */
const removeIndent: Run = (view, { line, structure }) => {
  const { state } = view;
  const from = structure.quoteTo ?? line.from;
  if (editChangesTable(state, [{ from, to: structure.contentFrom }])) return true;
  const changes = settledKeyEdit(state, state.changes({ from, to: structure.contentFrom }));
  if (changes) view.dispatch({ changes, selection: EditorSelection.cursor(from), userEvent: "delete.backward", scrollIntoView: true });
  return true;
};

/** The indent an emptied item leaves goes whole: spaces with no text after
 *  them do not show, and nor would taking one. */
const removeItemsIndent = (view: EditorView, { pos, line, structure }: Press): boolean => {
  const indent = pos === line.to && !structure.inCode ? itemsIndent(view.state, line) : null;
  return indent !== null && indent.to === pos && erase(view, indent, indent.from);
};

const closeGapAbove: Run = (view, { pos, line }) => {
  const { state } = view;
  const above = state.doc.line(line.number - 1);
  const table = tableStartingOn(state, line);
  if (table && above.number > 1 && closingGapBreaksTable(state, state.doc.line(above.number - 1), table)) return true;
  return erase(view, { from: above.from, to: line.from }, pos - (line.from - above.from));
};

const joinHeadingAbove: Run = (view, { line, structure }) => {
  if (!structure.heading) return false;
  const above = view.state.doc.line(line.number - 1);
  return parkAtRule(view, above, line) || joinAfterBareMarker(view, above.to, structure.heading.markTo, "backward") || erase(view, { from: above.to, to: structure.heading.markTo }, above.to);
};

/** Never edits the table's hidden source: the caret parks at the table's
 *  end, and from there the whole table goes. */
const parkAtTable: Run = (view, { pos, line }) => {
  const table = tableBefore(view, pos) ?? tableBefore(view, line.from);
  return table ? tableDeleteStep(view, table, pos, table.to) : false;
};

/** The line's own marker gives way to the one typed after it. */
const replaceMarker: Run = (view, { pos, structure, typed }) => {
  const own = structure.list ?? structure.heading;
  if (!own || !typed) return false;
  return edit(view, { from: own.markFrom, to: pos, insert: `${typed} ` }, own.markFrom + typed.length + 1, "input.type");
};

/**
 * The stock split leaves the empty item spelled `- [ ]`, without its space,
 * which the grammar reads as a bullet with the text `[ ]`. The line above
 * keeps an empty unchecked box; the text moves down with the marker and the
 * state it had (#95). The items after it count on.
 */
const splitTask: Run = (view, { pos, line, structure }) => {
  const { list } = structure;
  if (!list) return false;
  const { state } = view;
  const mark = state.sliceDoc(list.markFrom, list.markTo);
  const insert = `${state.lineBreak}${containerPrefix(state, line.from, list.markFrom)}${mark}`;
  const split = state.changes([
    { from: list.markFrom, to: list.markTo, insert: mark.replace(/\[[xX]\]/, "[ ]") },
    { from: pos, insert },
  ]);
  const changes = withListNumbers(state, split);
  return enter(view, changes, changes.mapPos(pos, 1));
};

/**
 * The empty item becomes an empty line, with one more above it when the
 * line above has text. Directly under that text, what is typed next would
 * be a further line of it (of the last item, of the paragraph), not the
 * paragraph the editor draws.
 */
const leaveList: Run = (view, { line, structure }) => {
  const { list } = structure;
  if (!list) return false;
  const { state } = view;
  // What stands in front of the marker: the quote the list is in.
  const prefix = state.sliceDoc(line.from, list.markFrom);
  const above = line.number > 1 ? state.doc.line(line.number - 1).text : "";
  const underText = above.startsWith(prefix) && above.slice(prefix.length).trim() !== "";
  const gap = underText ? `${prefix.trimEnd()}${state.lineBreak}` : "";
  const changes = settledKeyEdit(state, state.changes({ from: line.from, to: line.to, insert: `${gap}${prefix}` }));
  // Leaving would turn an item after it into code: Enter does nothing.
  return changes ? enter(view, changes, line.from + gap.length + prefix.length) : true;
};

/**
 * Split the line: what stands before `from` stays, `carried` starts the new
 * line, and the selection goes. Styled text cut in two is closed on one line
 * and opened on the next. Text split in front of a space starts the new line
 * without it.
 */
function split(view: EditorView, { pos, to, structure }: Press, from: number, upper: string, carried: string): boolean {
  const { state } = view;
  const rest = state.doc.lineAt(to);
  const inText = state.sliceDoc(rest.from, to).trim() !== "";
  const spaces = inText ? (/^[ \t]+(?=\S)/.exec(state.sliceDoc(to, rest.to))?.[0].length ?? 0) : 0;
  // A heading is one line: what follows it is a block of its own.
  const heading = Boolean(structure.heading ?? structure.headingInItem);
  const cut = breakStyled(state, pos, to, heading);
  const textEndsAt = heading ? headingTextEnd(state, rest, to) : rest.to;
  const start = Math.min(from, cut.from);
  const above = cut.before + upper + state.lineBreak + carried;
  const end = Math.max(to + spaces, cut.to);
  // A style that goes on past the line's end starts on the line after it.
  const edits = heading ? [{ from: start, to: Math.min(end, textEndsAt), insert: above + cut.after }, { from: textEndsAt, to: rest.to }] : [{ from: start, to: end, insert: above + cut.after }];
  return enter(view, edits, start + above.length + cut.caret);
}

/** Where the text before `pos` on its line ends, apart from spaces. */
function textEnd(state: EditorState, line: Line, pos: number): number {
  return line.from + state.sliceDoc(line.from, pos).trimEnd().length;
}

/** `to`, or past the list marker it stands at or in on a later line than
 *  `line`: the new item has its own marker, and the joined one's goes. */
function pastMarkerAt(state: EditorState, line: Line, to: number): number {
  const at = state.doc.lineAt(to);
  if (at.number === line.number) return to;
  const marker = lineStructure(state, at).list;
  return marker && to <= marker.markTo ? marker.markTo : to;
}

/** The line's text from `from` to `to`, with the markers of the items
 *  around the line's own written as spaces: the new line stands in those
 *  items, not as another of them. */
function containerPrefix(state: EditorState, from: number, to: number): string {
  let prefix = state.sliceDoc(from, to);
  treeAt(state, to).iterate({
    from,
    to,
    enter: (node) => {
      if (node.name !== "ListMark" && node.name !== "TaskMarker") return;
      if (node.from < from || node.to > to) return;
      const at = node.from - from;
      prefix = prefix.slice(0, at) + " ".repeat(node.to - node.from) + prefix.slice(at + node.to - node.from);
    },
  });
  return prefix;
}

/** The next item directly below, never with a gap. An ordered item takes
 *  the next number, and the items after it count on. A selection goes
 *  first, then the item splits where it was. */
const splitItem: Run = (view, press) => (press.structure.list ? enterInModel(view, press, press.structure.list.task) : false);

/** An empty line of a quote inside an item goes out of the quote, into the
 *  item. False where the line is not in an item. */
const leaveItemQuote: Run = (view, press) => enterInModel(view, press, false);

/** Enter on the model of the lines around the caret (docs/structure-core.md):
 *  the selection goes, then the item or the quote the line is in splits. */
function enterInModel(view: EditorView, press: Press, task: boolean): boolean {
  const { line, structure } = press;
  const { state } = view;
  const own = Math.max(press.pos, structure.list?.markTo ?? 0);
  const pos = press.pos === press.to ? splitPoint(state, line, structure, own) : own;
  const to = pos === own ? pastMarkerAt(state, line, Math.max(press.to, pos)) : pos;
  const entered = enterInItem(state, pos, to, task);
  // The caret stays at the text, past the hashes that moved down with it.
  return entered ? enter(view, entered.changes, entered.caret + own - pos) : false;
}

/** A line of a quote written without its mark gets one when it is split,
 *  so both halves stay in the quote. */
const continueQuote: Run = (view, press) => {
  const { line, structure } = press;
  const { state } = view;
  const own = structure.quote ? state.sliceDoc(line.from, structure.contentFrom) : "";
  // The line keeps its marks where a selection starts in front of them.
  const pos = structure.quote ? Math.max(press.pos, structure.contentFrom) : press.pos;
  const from = textEnd(state, line, pos);
  return split(view, { ...press, pos, to: Math.max(press.to, pos) }, from, from === line.from ? ">" : "", own || "> ");
};

/** The new line starts as this one does, up to the caret: its indent, and
 *  the quote a heading stands in. A line split inside its indent leaves an
 *  empty line above, not one of spaces. */
const newline: Run = (view, press) => {
  const { pos, line, structure } = press;
  const start = Math.min(pos, structure.contentFrom);
  return split(view, press, start === pos ? line.from : pos, "", view.state.sliceDoc(line.from, start));
};

/** An empty item written after its parent's marker, as in `- - `, leaves
 *  its list: its marker goes and the parent's stays. The parent, now
 *  empty, stands after an empty line when it would read as more of the
 *  paragraph above. */
const leaveInnerList: Run = (view, { line, structure }) => {
  const { list } = structure;
  if (!list) return false;
  const { state } = view;
  if (!afterParentMarker(state, line, list.markFrom)) return false;
  const outer = itemMarkedAt(state, list.markFrom)?.parent?.parent ?? null;
  const parent = outer?.name === "ListItem" ? outer : null;
  const gap = continuesParagraph(state, line, parent) ? gapLine(state, containerPrefix(state, line.from, list.markFrom)) : "";
  const changes = settledKeyEdit(state, state.changes([{ from: line.from, insert: gap }, { from: list.markFrom, to: line.to }]));
  return changes ? enter(view, changes, changes.mapPos(list.markFrom, -1)) : true;
};

/** A list marker stands before `markFrom` on `line`, as in `- - a`. */
function afterParentMarker(state: EditorState, line: Line, markFrom: number): boolean {
  return containerPrefix(state, line.from, markFrom) !== state.sliceDoc(line.from, markFrom);
}

/** Left empty, `item` would read as more of the paragraph that ends on the
 *  line above: an empty item cannot interrupt a paragraph in its own
 *  container, and only the first item of a list stands right after one. */
function continuesParagraph(state: EditorState, line: Line, item: ItemNode | null): boolean {
  const container = item?.parent?.parent;
  const above = paragraphContainerAbove(state, line);
  if (!item || itemBefore(item) || !container || !above) return false;
  return above.name === container.name && above.from === container.from;
}

/** Insert `above` and a line break in front of the caret's line. */
function openAbove(view: EditorView, { pos, line }: Press, above: string): boolean {
  const { state } = view;
  const insert = above + state.lineBreak;
  const ended = stylesEndedAfter(state, [line.number - 1]);
  const { doc } = state.update({ changes: ended, filter: false }).state;
  const opened = ended.compose(ChangeSet.of({ from: doc.line(line.number).from, insert }, doc.length));
  return enter(view, opened, ended.mapPos(pos, 1) + insert.length);
}

/** The new empty item takes the line's start, outer markers included, and
 *  the item moves down inside them. Where it would read as more of the
 *  paragraph above, it stands after an empty line in the line's quote.
 *  The item moved down, and those counting up after it, count on. */
const openItemAbove: Run = (view, press) => {
  const { list } = press.structure;
  if (!list) return false;
  const { state } = view;
  const { line } = press;
  const item = itemMarkedAt(state, list.markFrom);
  // A marker with no space after it is drawn as text.
  const marker = `${state.sliceDoc(line.from, list.markTo).trimEnd()} `;
  const inside = containerPrefix(state, line.from, list.markFrom);
  const insert = continuesParagraph(state, line, item) ? gapLine(state, inside) : "";
  const changes = withListNumbers(state, state.changes({ from: line.from, to: list.markFrom, insert: insert + marker + state.lineBreak + inside }));
  return edit(view, changes, changes.mapPos(press.pos, 1), "input");
};

/** An empty line in the quotes `inside` holds. */
function gapLine(state: EditorState, inside: string): string {
  return inside.trimEnd() + state.lineBreak;
}

/** A line of code splits into two lines of its block: the new line starts
 *  as this one does up to its code, the code's own indent included, with
 *  the markers of the items around it written as spaces. Spaces are code,
 *  so none are dropped. A fence outside a quote is left to the fence's
 *  keys and its language's indent. */
const splitCode: Run = (view, { pos, to, line, structure }) => {
  if (structure.inFence && !structure.quote) return false;
  const { state } = view;
  const prefixEnd = blockPrefixEnd(state, line);
  const indentEnd = prefixEnd + (/^[ \t]*/.exec(state.sliceDoc(prefixEnd, line.to))?.[0].length ?? 0);
  // Split in the indent, the line splits where its code starts: the new
  // line takes the whole indent, the line above keeps what is before the caret.
  const insert = state.lineBreak + containerPrefix(state, line.from, indentEnd);
  return enter(view, { from: pos, to: pos < indentEnd ? Math.max(to, indentEnd) : to, insert }, pos + insert.length);
};

/** Splitting at a heading's start would keep the hashes on the empty line
 *  and turn the heading's text into body text. */
const moveHeadingDown: Run = (view, { pos, line, structure }) => {
  const { heading } = structure;
  if (!heading) return false;
  // What stands in front of the hashes (a quote's `> `) starts both lines.
  const insert = view.state.lineBreak + view.state.sliceDoc(line.from, heading.markFrom);
  return enter(view, { from: heading.markFrom, insert }, pos + insert.length);
};

/** Delete the selected text, unless the selection or the range left after
 *  keeping its line's marker would change a table's extent. */
function deleteSelection(view: EditorView, { pos, to: end }: Press): boolean {
  const taken = deletedRange(view.state, pos, end);
  const { to } = taken;
  // A line break that keeps a table or a formula apart stays.
  if (taken.from === to || selectionBreaksTable(view.state, pos, end)) return true;
  const from = selectedTextFrom(view.state, taken.from, to);
  return (
    deleteAcross(view, from, to) ||
    selectionBreaksTable(view.state, pos, to) ||
    selectionBreaksTable(view.state, from, to) ||
    applyDeletion(view, from, to, true)
  );
}

export const ACTIONS: Record<Action, Run> = {
  deleteBefore: (view, press) => removeItemsIndent(view, press) || deleteBefore(view, press.pos),
  removeMarker,
  markerToIndent,
  removeIndent,
  closeGapAbove,
  joinHeadingAbove,
  parkAtTable,
  parkAtFence: (view, { pos }) => fenceBackspaceGuard(view, pos),
  deleteSelection,
  deleteAfter: (view, { pos }) => deleteAfter(view, pos),
  replaceMarker,
  splitItem,
  leaveItemQuote,
  splitTask,
  leaveList,
  continueQuote,
  newline,
  openItemAbove,
  openLineAbove: (view, press) => openAbove(view, press, ""),
  leaveInnerList,
  moveHeadingDown,
  splitCode,
  indentItem: (view) => indentListItem(view),
  outdentItem: (view) => outdentListItem(view),
  nothing: () => true,
  typeText: () => false,
  blockRule: () => false,
};
