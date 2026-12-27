/**
 * The one place a line key is decided. A key pressed with a caret is read as
 * a state — the kind of the caret's line, the kind of the line beside it, and
 * where in the line the caret is — and the table names the action for it.
 */

import { insertNewlineAndIndent } from "@codemirror/commands";
import { EditorSelection, type EditorState, type Line, Prec, type Transaction, type TransactionSpec } from "@codemirror/state";
import { type Command, EditorView, keymap } from "@codemirror/view";

import { closingAt } from "../core/closingHashes";
import { lineStructure, type LineStructure, splitPoint } from "../core/lineStructure";
import { lineBreakSite } from "../interaction/lineBreak";
import { selectedTextFrom, wholeLinesEnd } from "../interaction/selectedText";
import { softBreak } from "../interaction/softBreak";
import { tableBefore } from "../interaction/visibleDelete";
import { visibleCharBefore } from "../interaction/visiblePosition";
import { openNumberRange } from "../list/numberEditing";
import { withItemsKept } from "../structure/listNumbersAfter";
import { replaceAcross } from "../structure/replaceAcross";
import { breakCutsTable } from "../table/selectionTableGuard";
import { startsTable } from "../table/tableJoinGuard";
import { ACTIONS, type Press } from "./actions";
import { hostCaretAt, hostLine, lineKeyRulesFacet, namedKindOfLine, runHostRules } from "./hostRules";
import { caretAt, kindOfLine, type CaretAt, type LineKind } from "./lineKind";
import { actionsFor, type LineKeyName } from "./table";

/**
 * Where Backspace finds the caret. Nothing VISIBLE between the caret and the
 * start of the line's text counts as the start, wherever the caret sits
 * among hidden markers or in front of the line's own.
 */
function backspaceAt(view: EditorView, { pos, line, structure }: Press, kind: LineKind): CaretAt {
  if (openNumberRange(view.state)) return "number";
  // A table is one drawn block: the caret is before it, after it, or among
  // the source of a table it does not stand beside.
  if (kind === "table") {
    if (tableBefore(view, pos)?.to === pos) return "end";
    return startsTable(view.state, pos) ? "start" : "middle";
  }
  const start = textStart(structure);
  const before = visibleCharBefore(view, pos);
  // A quote or a heading after the list marker is the line's innermost mark,
  // taken by the rule for the caret in the line, not the list's.
  const marks = structure.marksAfterMarker;
  if (marks && pos > marks.innermost && (!before || before.to <= marks.to)) return "middle";
  if (before && before.to > start) return pos === line.to ? "end" : "middle";
  return view.state.sliceDoc(start, line.to).trim() === "" ? "blank" : "start";
}

/** The line beside the caret's: where a selection ends, the line below for
 *  Delete, the line above for every other key. */
function besideLine({ state }: EditorView, key: LineKeyName, { to, line }: Press, at: CaretAt): number {
  if (at === "selection") return state.doc.lineAt(to).number;
  return line.number + (key === "Delete" ? 1 : -1);
}

function run(view: EditorView, key: LineKeyName, press: Press, line: LineKind, at: CaretAt): boolean {
  const { state } = view;
  const besideNumber = besideLine(view, key, press, at);
  const beside = kindOfLine(state, besideNumber);
  // A host's rules are asked first, and see the kinds and places its readers name.
  if (state.facet(lineKeyRulesFacet).length > 0) {
    const host = hostLine(state, press.line);
    const asked = {
      ...press,
      key,
      kind: host?.kind ?? line,
      beside: namedKindOfLine(state, besideNumber),
      at: host && at !== "selection" ? hostCaretAt(state, press.line, press.pos, host) : at,
    };
    if (runHostRules(view, asked)) return true;
  }
  return actionsFor(key, line, beside, at).some((action) => ACTIONS[action](view, press));
}

/** Delete by the table. At the end of a heading's text it is for the line
 *  below: it is pressed behind the hashes the heading can end in, and the
 *  caret comes back in front of any it leaves. */
export function deleteKey(view: EditorView): boolean {
  const { main } = view.state.selection;
  const closing = main.empty ? closingAt(view.state, main.head) : null;
  if (!closing) return lineKey(view, "Delete");
  const isTaken = lineKey(view, "Delete", closing.to);
  const left = closingAt(view.state, view.state.selection.main.head);
  if (left) view.dispatch({ selection: { anchor: left.from } });
  return isTaken;
}

/** Run `key` by the table, pressed at `caret`. False when the table leaves the key to the
 *  bindings below it. */
export function lineKey(view: EditorView, key: "Backspace" | "Delete" | "Enter" | "Tab" | "Shift-Tab", caret = view.state.selection.main.from): boolean {
  const { state } = view;
  const { main } = state.selection;
  // Enter at the edge of styled text splits the line outside its markers.
  const from = key === "Enter" ? lineBreakSite(state, caret) : caret;
  const to = key === "Enter" ? Math.max(from, lineBreakSite(state, wholeLinesEnd(state))) : main.to;
  const line = state.doc.lineAt(from);
  const structure = lineStructure(state, line);
  const kind = kindOfLine(state, line.number);
  let at = caretAt(state, line, from);
  // Enter in front of the line's text splits the line where its text
  // starts: the marks in front of it belong to the line, not to the split.
  const pos = key === "Enter" && IN_FRONT_OF_TEXT.has(at) ? textStart(structure) : from;
  if (pos !== from) at = "start";
  if (key === "Enter" && main.empty) {
    const splitsAt = splitPoint(state, line, structure, pos);
    if (splitsAt !== pos) at = caretAt(state, line, splitsAt);
  }
  const press: Press = { pos, to: main.empty ? pos : to, line, structure };
  if (key === "Backspace" && main.empty) at = backspaceAt(view, press, kind);
  return run(view, key, press, kind, at);
}

const IN_FRONT_OF_TEXT: ReadonlySet<CaretAt> = new Set(["margin", "indent", "marker"]);

function textStart(structure: LineStructure): number {
  return (structure.list ?? structure.heading)?.markTo ?? structure.contentFrom;
}

const TYPED: [RegExp, LineKeyName][] = [
  [/^#{1,6}$/, "TypeHeading"],
  [/^[-*+]$/, "TypeBullet"],
  [/^\d+[.)]$/, "TypeOrdered"],
  [/^>$/, "TypeQuote"],
];

/** A typed marker replaces a marker of another kind, at any depth of nesting. */
function markedAs(structure: LineStructure): LineKind | null {
  if (structure.inCode) return null;
  if (structure.list) return structure.list.task ? "task" : structure.list.kind;
  return structure.heading ? "heading" : null;
}

/**
 * The space that completes a marker typed right after a line's own marker
 * (`- #` then space) is a line key of its own: the table says whether the
 * typed marker replaces the line's.
 */
export const typedMarkers = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== " " || from !== to) return false;
  const { state } = view;
  const line = state.doc.lineAt(from);
  const structure = ownStructure(state, line, from);
  const own = structure.list ?? structure.heading;
  const kind = markedAs(structure);
  if (!own || !kind || from <= own.markTo) return false;
  const typed = state.sliceDoc(own.markTo, from);
  const key = TYPED.find(([marker]) => marker.test(typed))?.[1];
  return key ? run(view, key, { pos: from, to, line, structure, typed }, kind, "start") : false;
});

/** The structure of `line` before the marker typed up to `typedTo`. Half
 *  typed after the line's own marker, `-` or `1.` reads as an empty item
 *  inside it; the line's own is the item around it. */
function ownStructure(state: EditorState, line: Line, typedTo: number): LineStructure {
  const structure = lineStructure(state, line);
  const list = structure.list;
  if (!list || list.markTo < typedTo || list.markFrom === line.from) return structure;
  const before = state.update({ changes: { from: list.markFrom, to: typedTo } }).state;
  const outer = lineStructure(before, before.doc.lineAt(line.from));
  return outer.list && outer.list.markTo <= list.markFrom ? outer : structure;
}

const enterAt: Command = (view) => lineKey(view, "Enter");
/** In code a line break is the one Enter makes. */
const shiftEnterAt: Command = (view) => softBreak(view) || lineKey(view, "Enter");

/** Whether the selection takes a part of a table: the key is taken, and the
 *  table stays. */
const leavesTable = ({ state }: EditorView): boolean => state.selection.ranges.some(({ from, to }) => breakCutsTable(state, from, to));

/** `breaks` where a selection with an end in a code block was, in one edit
 *  with the deletion. False for any other selection. */
function overBlocks(view: EditorView, breaks: Command): boolean {
  const { state } = view;
  const { main, ranges } = state.selection;
  const cut = ranges.length > 1 ? null : replaceAcross(state, selectedTextFrom(state, main.from, main.to, true), main.to);
  if (!cut || cut === "refused") return cut !== null;
  const taken = state.update({ changes: cut.changes, selection: EditorSelection.cursor(cut.caret), filter: false });
  // An item left without text right under other text would be text to them.
  const items = withItemsKept(taken);
  const left = items ? state.update({ changes: items.changes, selection: items.selection, filter: false }).state : taken.state;
  let broken: Transaction | null = null;
  // These commands ask a view for its state and dispatch alone. The rules for
  // edits are for the whole edit, not for a note without the selection.
  const target = { state: left, dispatch: (tr: Transaction) => void (broken = tr) };
  const asView = { ...target, dispatch: (...specs: TransactionSpec[]) => target.dispatch(left.update(...specs, { filter: false })) } as unknown as EditorView;
  if (!breaks(asView)) insertNewlineAndIndent(target);
  if (!broken) return true;
  const { changes, newSelection } = broken as Transaction;
  const edit = { changes: (items?.changes ?? taken.changes).compose(changes), selection: newSelection };
  view.dispatch({ ...(withItemsKept(state.update({ ...edit, filter: false })) ?? edit), userEvent: "input", scrollIntoView: true });
  return true;
}

/** Enter, Tab and Shift-Tab by the table, and Shift-Enter, ahead of every other binding.
 *  Backspace and Delete are bound in `deleteNormalizerKeymap`. */
export const lineKeysKeymap = Prec.highest(
  keymap.of([
    { key: "Enter", run: (view) => leavesTable(view) || overBlocks(view, enterAt) || lineKey(view, "Enter"), shift: (view) => leavesTable(view) || overBlocks(view, shiftEnterAt) || shiftEnterAt(view) },
    { key: "Tab", run: (view) => lineKey(view, "Tab"), shift: (view) => lineKey(view, "Shift-Tab") },
  ]),
);
