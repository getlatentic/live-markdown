/**
 * The keys CodeMirror binds to its own commands, which edit the source: a
 * line moved, copied or deleted, a line broken open, two letters swapped, and
 * the Mac's and Emacs' other names for Backspace, Delete and Tab. Here each
 * keeps the rules of the note. While the markers show, the stock ones run.
 */

import { toggleBlockComment, toggleComment } from "@codemirror/commands";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { type ChangeSet, EditorSelection, type EditorState, Prec } from "@codemirror/state";
import { type Command, type EditorView, keymap, runScopeHandlers } from "@codemirror/view";

import { lineStructure } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { textStartFrom } from "../core/textStart";
import type { Way } from "../structure/blockUnit";
import { copyLines, moveLines, selectedLines } from "../structure/moveLines";
import { visibleBackspace, visibleDeleteForward } from "./deleteNormalizer";
import { deleteWordBackward } from "./groupDelete";
import { drawnBlockEdgeAt, visibleCharAfter, visibleCharBefore } from "./visiblePosition";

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

/** What goes in above the caret's lines, or below them, moves no caret past it. */
function dispatchLines(view: EditorView, changes: ChangeSet | null, way: Way, userEvent: string): boolean {
  if (!changes) return true;
  const { anchor, head } = view.state.selection.main;
  const place = (pos: number) => changes.mapPos(pos, way === "down" ? 1 : -1);
  view.dispatch({ changes, selection: { anchor: place(anchor), head: place(head) }, userEvent, scrollIntoView: true });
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
  view.dispatch({ selection: view.state.doc.eq(state.doc) ? main : { anchor: textStartFrom(view.state, head) ?? head } });
  return true;
};

/** Enter at the end of the line, wherever in it the caret is. */
const lineBelow: Command = (view) => {
  view.dispatch({ selection: { anchor: view.state.doc.lineAt(view.state.selection.main.to).to } });
  return asKey("Enter")(view);
};

/** Enter, with the caret left where it was. */
const breakBehindCaret: Command = (view) => {
  const { main } = view.state.selection;
  asKey("Enter")(view);
  view.dispatch({ selection: { anchor: Math.min(main.from, view.state.doc.length) } });
  return true;
};

/** The two letters around the caret change places, or the last two of the
 *  line at its end. Markers between them stay. */
const swapLetters: Command = (view) => {
  const { state } = view;
  const { main } = state.selection;
  if (!main.empty) return true;
  const line = state.doc.lineAt(main.head);
  const inLine = (char: { from: number; to: number } | null) => (char && char.from >= line.from && char.to <= line.to ? char : null);
  const after = inLine(visibleCharAfter(view, main.head)) ?? inLine(visibleCharBefore(view, main.head));
  const before = after && inLine(visibleCharBefore(view, after.from));
  if (!before || !after) return true;
  const text = (char: { from: number; to: number }) => state.sliceDoc(char.from, char.to);
  const isLetter = (char: { from: number; to: number }) => [...text(char)].length === 1;
  if (!isLetter(before) || !isLetter(after)) return true;
  const changes = [{ ...before, insert: text(after) }, { ...after, insert: text(before) }];
  view.dispatch({ changes, selection: EditorSelection.cursor(after.to), userEvent: "move.character", scrollIntoView: true });
  return true;
};

/** Whether the caret is in code of a language that is known. */
function inKnownCode(state: EditorState): boolean {
  const { head } = state.selection.main;
  return lineStructure(state, state.doc.lineAt(head)).inCode && !markdownLanguage.isActiveAt(state, head);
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
