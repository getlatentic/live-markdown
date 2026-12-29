/**
 * Formatting commands — spec section 9.
 *
 * Cmd/Ctrl + B → toggle bold (`**…**`)
 * Cmd/Ctrl + I → toggle italic (`*…*`)
 * Cmd/Ctrl + E → toggle inline code (`` `…` ``)
 *
 * Toggle, not insert: pressing Cmd+B with the caret already inside a
 * `StrongEmphasis` removes the bold, mirroring Tiptap / Pages / Word.
 *
 * Cmd+K (link popover) is Phase 2.8 — it needs a UI affordance and
 * is intentionally not bound here.
 *
 * With nothing selected they say what the next letters look like
 * (typingFormat.ts); with a selection they style the selected letters.
 */

import { EditorSelection, Prec, type ChangeSet, type EditorState, type Extension } from "@codemirror/state";
import { type Command, EditorView, keymap } from "@codemirror/view";
import { whenEditable } from "../core/whenEditable";
import { closingFrom } from "../core/closingHashes";
import { blockPrefixEnd, lineStructure } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { textStartFrom } from "../core/textStart";
import { editSelectedCells } from "../core/selectedCells";
import { spansTouching } from "../core/inlineSpan";
import { isDrawnLine } from "../core/drawnWholeLine";
import { treeAt } from "../core/treeAt";
import { visitRange } from "../core/visitRange";
import { outOfEscape } from "../inline/edit";
import type { Style } from "../inline/model";
import { everyPart, holdsText, restyle, type Restyled, type TextRange } from "../inline/restyle";
import { fenceOpenedOn } from "../structure/openerText";
import { hasStyle, withoutStyle, withStyle } from "../inline/style";
import { BOLD, CODE, ITALIC, toggleTyping, toggleWrittenPair } from "./typingFormat";

/** `from`–`to` selected in the direction the user selected `sel`. */
function selectLike(sel: { anchor: number; head: number }, from: number, to: number): EditorSelection {
  return sel.head < sel.anchor ? EditorSelection.single(to, from) : EditorSelection.single(from, to);
}

/** The selected text of each line from `from` to `to`, starting where the
 *  line's own text starts, after every marker that starts it. Code keeps its
 *  text as written. */
function selectedParts(state: EditorState, from: number, to: number): TextRange[] {
  const parts: TextRange[] = [];
  for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) {
    const line = state.doc.line(n);
    const structure = lineStructure(state, line);
    const textStart = Math.max(blockPrefixEnd(state, line), structure.contentFrom);
    if (structure.inCode || fenceOpenedOn(state, line.from) || treeAt(state, line.to).resolveInner(line.to, -1).name === "HorizontalRule") continue;
    const texts = cellsOf(state, line.from, line.to) ?? (isDrawnLine(state, line) ? [] : [{ from: textStart, to: closingFrom(state, line) ?? line.to }]);
    for (const text of texts) {
      const part = { from: Math.max(from, text.from), to: Math.min(to, text.to) };
      if (part.from < part.to && state.sliceDoc(part.from, part.to).trim() !== "") parts.push(part);
    }
  }
  return parts;
}

/** The cells on a line of a table, none on the line under its header, or null
 *  for a line of anything else. */
function cellsOf(state: EditorState, from: number, to: number): TextRange[] | null {
  let isTable = false;
  const cells: TextRange[] = [];
  visitRange(treeAt(state, to), from, to, (node) => {
    isTable ||= node.name === "Table" && node.from < to && from < node.to;
    if (node.name === "TableCell" && node.from >= from && node.to <= to) cells.push({ from: node.from, to: node.to });
    return node.name !== "TableCell";
  });
  return isTable ? cells : null;
}

/** `part` without the spaces at its ends, which bold and italic leave out;
 *  code keeps them. */
function withoutEdges(state: EditorState, { from, to }: TextRange, style: Style): TextRange {
  if (style.name === CODE.name) return { from, to };
  const text = state.sliceDoc(from, to);
  return { from: from + text.length - text.trimStart().length, to: to - (text.length - text.trimEnd().length) };
}

/**
 * Dispatch a toggle's `changes` with the `selection` it leaves. Redo puts
 * back the selection from before the toggle, mapped through it, unless one
 * was recorded after it; a selection that differs from that mapping is
 * recorded, so redo leaves the same selection the toggle did.
 */
function dispatchToggle(view: EditorView, changes: ChangeSet, selection: EditorSelection, userEvent: string): void {
  const redone = view.state.selection.map(changes);
  view.dispatch({ changes, selection, userEvent });
  if (!redone.eq(selection)) view.dispatch({ selection, userEvent: "select" });
}

/** The text of the construct the caret stands in or beside. */
function constructAt(state: EditorState, pos: number, style: Style): TextRange | null {
  const span = spansTouching(state, pos).find(({ name }) => name === style.name);
  return span ? { from: span.textFrom, to: span.textTo } : null;
}

/** Take the style off the construct around the caret, which keeps its place
 *  in the text. */
function clearAround(view: EditorView, { from, to }: TextRange, style: Style): void {
  const { state } = view;
  const cleared = restyle(state, [{ from, to }], (inline, start, end) => withoutStyle(inline, start, end, style.name), style.name === CODE.name ? "text" : undefined);
  if (!cleared) return;
  const changes = state.changes(cleared.changes);
  const caret = outOfEscape(state.update({ changes, filter: false }).state, state.selection.main.head === to ? cleared.to : Math.min(cleared.to, Math.max(cleared.from, changes.mapPos(state.selection.main.head, -1))));
  dispatchToggle(view, changes, EditorSelection.single(caret), "input.format.unwrap");
}

/** The style goes off the texts where all of them have it, and on otherwise.
 *  A style ends with its line, so each line has its own. */
function toggled(state: EditorState, style: Style, texts: readonly TextRange[]): (Restyled & { userEvent: string }) | null {
  const parts = texts.map((part) => withoutEdges(state, part, style));
  const off = everyPart(state, parts, (inline, from, to) => hasStyle(inline, from, to, style.name));
  const styled = restyle(state, parts, (inline, from, to) => (off ? withoutStyle(inline, from, to, style.name) : withStyle(inline, from, to, style)), style.name !== CODE.name ? undefined : off ? "text" : "code");
  return styled && { ...styled, userEvent: off ? "input.format.unwrap" : "input.format.wrap" };
}

function toggleSelected(view: EditorView, style: Style, texts: readonly TextRange[]): void {
  const { state } = view;
  const edit = toggled(state, style, texts);
  if (edit) dispatchToggle(view, state.changes(edit.changes), selectLike(state.selection.main, edit.from, edit.to), edit.userEvent);
}

/** The style on or off the selected cells of a table. */
function toggleCells(view: EditorView, style: Style): boolean {
  const { state } = view;
  return editSelectedCells(view, (cells) => {
    const texts = cells.filter((cell) => holdsText(state, cell));
    const edit = texts.length > 0 ? toggled(state, style, texts) : null;
    return edit && { changes: edit.changes, userEvent: edit.userEvent };
  });
}

function makeToggleCommand(style: Style): Command {
  return function toggle(view) {
    if (toggleCells(view, style)) return true;
    const { state } = view;
    const { main } = state.selection;
    // Code is text as written: the key is taken and changes nothing.
    if (lineStructure(state, state.doc.lineAt(main.from)).inCode && state.doc.lineAt(main.from).to >= main.to) return true;
    if (!main.empty) {
      const parts = selectedParts(state, main.from, main.to);
      const texts = parts.filter((part) => holdsText(state, part));
      if (texts.length > 0) toggleSelected(view, style, texts);
      if (texts.length > 0 || parts.length === 0) return true;
      // Hidden markers alone: the reader sees a caret.
      view.dispatch({ selection: { anchor: main.head } });
      return toggle(view);
    }
    const at = textStartFrom(state, main.head) ?? main.head;
    if (markersHidden(state) && toggleTyping(view, style, at)) return true;
    const construct = constructAt(state, main.head, style);
    if (construct) clearAround(view, construct, style);
    else toggleWrittenPair(view, style.open);
    return true;
  };
}

export const formatCommands = whenEditable({
  toggleBold: makeToggleCommand(BOLD),
  toggleItalic: makeToggleCommand(ITALIC),
  toggleInlineCode: makeToggleCommand(CODE),
});

export const formatCommandsKeymap: Extension = Prec.high(
  keymap.of([
    { key: "Mod-b", run: formatCommands.toggleBold },
    { key: "Mod-i", run: formatCommands.toggleItalic },
    { key: "Mod-e", run: formatCommands.toggleInlineCode },
  ]),
);
