/**
 * The keys CodeMirror binds to its own commands, which edit the source: a
 * line moved, copied or deleted, a line broken open, two letters swapped, and
 * the Mac's and Emacs' other names for Backspace, Delete and Tab. Here each
 * keeps the rules of the note. While the markers show, the stock ones run.
 */

import { toggleBlockComment, toggleComment } from "@codemirror/commands";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { EditorSelection, type EditorState, Prec } from "@codemirror/state";
import { type Command, type EditorView, keymap, runScopeHandlers } from "@codemirror/view";

import { closingAt } from "../core/closingHashes";
import { markersHidden } from "../core/markersHidden";
import { textStartFrom } from "../core/textStart";
import { swapped } from "../inline/swap";
import { areInCode, type Way } from "../structure/blockUnit";
import { carried, copyLines, type LinesEdit, moveLines, selectedLines } from "../structure/moveLines";
import { visibleBackspace, visibleDeleteForward } from "./deleteNormalizer";
import { deleteWordBackward } from "./groupDelete";
import { drawnBlockEdgeAt, pastPrefix } from "./visiblePosition";

/** `command` while the markers are hidden and one place is selected. */
const inNote =
  (command: Command): Command =>
  (view) => {
    if (!markersHidden(view.state)) return false;
    return view.state.selection.ranges.length > 1 || view.state.readOnly || command(view) || true;
  };

/** The key named, by whatever takes it. */
const asKey =
  (key: string, shiftKey = false): Command =>
  (view) =>
    runScopeHandlers(view, new KeyboardEvent("keydown", { key, shiftKey }), "editor");

function dispatchLines(view: EditorView, edit: LinesEdit | null, way: Way, userEvent: string): boolean {
  if (!edit) return true;
  const { state } = view;
  const { anchor, head } = state.selection.main;
  const place = (pos: number) => carried(state, edit, pos, way);
  view.dispatch({ changes: edit.changes, selection: { anchor: place(anchor), head: place(head) }, userEvent, scrollIntoView: true });
  return true;
}

const moving = (way: Way): Command => (view) => dispatchLines(view, moveLines(view.state, way), way, "move.line");
const copying = (way: Way): Command => (view) => dispatchLines(view, copyLines(view.state, way), way, "input.copyline");

/** The lines selected, or the drawn block the caret is beside, with a line
 *  break, go as a selection of them does. */
const deleteLines: Command = (view) => {
  const { state } = view;
  const { main } = state.selection;
  const block = main.empty ? drawnBlockEdgeAt(state, main.head) : null;
  const lines = selectedLines(state);
  const from = block?.from ?? state.doc.line(lines.first).from;
  const to = block?.to ?? state.doc.line(lines.last).to;
  if (from === 0 && to === state.doc.length) view.dispatch({ selection: { anchor: from, head: to } });
  else view.dispatch({ selection: to < state.doc.length ? { anchor: from, head: to + 1 } : { anchor: from - 1, head: to } });
  if (view.state.selection.main.empty) return true;
  visibleDeleteForward(view);
  const { head } = view.state.selection.main;
  view.dispatch({ selection: view.state.doc.eq(state.doc) ? main : { anchor: textStartFrom(view.state, head) ?? closingAt(view.state, head)?.from ?? head } });
  return true;
};

/** Enter at the end of the line, wherever in it the caret is, or of the drawn
 *  block the caret is beside. */
const lineBelow: Command = (view) => {
  const { state } = view;
  const { to } = state.selection.main;
  view.dispatch({ selection: { anchor: drawnBlockEdgeAt(state, to)?.to ?? state.doc.lineAt(to).to } });
  return asKey("Enter")(view);
};

const EMPTY_ITEM = /^[\s>]*(?:[-*+]|\d+[.)])(?:\s+\[.\])?\s*$/;

/** Enter, with the caret left where it was. */
const breakBehindCaret: Command = (view) => {
  const { lines } = view.state.update(view.state.replaceSelection("")).state.doc;
  const startedOn = view.state.doc.lineAt(view.state.selection.main.from).number;
  asKey("Enter")(view);
  const { doc, selection } = view.state;
  const { number } = doc.lineAt(selection.main.head);
  // The new item of one left empty goes past the lines under that one.
  const isLeftEmpty = startedOn < number && EMPTY_ITEM.test(doc.line(startedOn).text);
  if ((doc.lines <= lines && !isLeftEmpty) || number === 1) return true;
  const { to, text } = doc.line(isLeftEmpty ? startedOn : number - 1);
  // Text right behind a marker would make it text.
  const space = /(?:^|[\s>])(?:#{1,6}|[-*+]|\d+[.)])$/.test(text) ? " " : "";
  view.dispatch({ changes: { from: to, insert: space }, selection: { anchor: to + space.length }, userEvent: "input" });
  return true;
};

/** The two letters around the caret change places, or the last two of the
 *  line at its end. */
const swapLetters: Command = (view) => {
  const { state } = view;
  const { main } = state.selection;
  if (!main.empty) return true;
  const line = state.doc.lineAt(main.head);
  const prefixEnd = pastPrefix(state, line);
  const indent = /^[ \t]*/.exec(state.sliceDoc(prefixEnd, line.to))![0].length;
  const edit = swapped(state, main.head, prefixEnd + indent);
  if (!edit || drawnBlockEdgeAt(state, main.head)) return true;
  const { from, to, insert, caret } = edit;
  view.dispatch({ changes: { from, to, insert }, selection: EditorSelection.cursor(from + caret), userEvent: "move.character", scrollIntoView: true });
  return true;
};

/** Whether all that is selected is in one block of code, of a language that
 *  is known. */
function inKnownCode(state: EditorState): boolean {
  const { from, to } = state.selection.main;
  const lines = { first: state.doc.lineAt(from).number, last: state.doc.lineAt(to).number };
  return areInCode(state, lines) && [from, to].every((pos) => !markdownLanguage.isActiveAt(state, pos));
}

/** A comment is for code: around text it would write HTML in the note. */
const commenting = (command: Command): Command => (view) => !inKnownCode(view.state) || command(view);

export const wholeLineKeymap = Prec.high(
  keymap.of([
    { key: "Shift-Backspace", run: inNote(visibleBackspace) },
    { mac: "Ctrl-h", run: inNote(visibleBackspace) },
    { mac: "Ctrl-d", run: inNote(visibleDeleteForward) },
    { mac: "Ctrl-Alt-h", run: inNote(deleteWordBackward) },
    { key: "Mod-]", run: inNote(asKey("Tab")) },
    { key: "Mod-[", run: inNote(asKey("Tab", true)) },
    { key: "Mod-Alt-\\", run: inNote(() => true) },
    { key: "Alt-ArrowUp", run: inNote(moving("up")) },
    { key: "Alt-ArrowDown", run: inNote(moving("down")) },
    { key: "Shift-Alt-ArrowUp", run: inNote(copying("up")) },
    { key: "Shift-Alt-ArrowDown", run: inNote(copying("down")) },
    { key: "Shift-Mod-k", run: inNote(deleteLines) },
    { key: "Mod-Enter", run: inNote(lineBelow) },
    { mac: "Ctrl-o", run: inNote(breakBehindCaret) },
    { mac: "Ctrl-t", run: inNote(swapLetters) },
    { key: "Mod-/", run: inNote(commenting(toggleComment)) },
    { key: "Alt-A", mac: "Ctrl-A", run: inNote(commenting(toggleBlockComment)) },
  ]),
);
