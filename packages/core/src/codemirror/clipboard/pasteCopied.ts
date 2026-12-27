/** A paste of text this editor copied, as an edit of the note alone, so that a
 *  drop can make the same one. */

import { type EditorState, Text, type TransactionSpec } from "@codemirror/state";

import { besideBlock } from "../interaction/blockEdgeTyping";
import { lineBreakSite } from "../interaction/lineBreak";
import { markersHidden } from "../core/markersHidden";
import { pastedOnOpener } from "../structure/openerText";
import { asCode } from "../structure/replaceAcross";
import { takesBlockBelow } from "../structure/underBlock";
import { AS_MARKDOWN, CODE, countedFromOne, IN_PLACE, inCode, LINE, LINE_OF_CODE, lineInText, MARKED, pasteInPlace, pastedElsewhere, TEXT } from "./copiedFrom";

export type PasteEvent = "input.paste" | "input.paste.verbatim" | typeof AS_MARKDOWN;

/** `text` pasted beside the drawn block the caret is at the edge of, or in the
 *  code when it is on a fence; null at neither. */
export function pasteBesideBlock(state: EditorState, text: string): TransactionSpec | null {
  const { main, ranges } = state.selection;
  const plain = text.replace(/\r\n?/g, "\n");
  if (ranges.length > 1 || !main.empty || plain.trim() === "") return null;
  const beside = besideBlock(state, main.from, plain, true) ?? onFence(state, plain);
  return beside && { ...beside, userEvent: beside.userEvent ?? "input.paste" };
}

/** `text` pasted over the selection. */
export const pasteText = (state: EditorState, text: string, userEvent: PasteEvent = "input.paste"): TransactionSpec =>
  pasteBesideBlock(state, text) ?? { ...state.replaceSelection(text), userEvent };

/** `text` pasted in the code of a block whose fence the caret is on: the one
 *  that opens it, or the one a selection put there leaves. */
function onFence(state: EditorState, text: string): TransactionSpec | null {
  const { head } = state.selection.main;
  const put = markersHidden(state) ? pastedOnOpener(state, head, text) : null;
  if (put) return { changes: { from: put.from, insert: put.insert }, selection: { anchor: put.from + put.caret } };
  if (text.endsWith("\n") || !/```|~~~/.test(state.doc.lineAt(head).text)) return null;
  const at = state.update({ selection: { anchor: head } }).state.selection.main.head;
  if (at === head || !inCode(state, at)) return null;
  const insert = asCode(state, at, at, Text.of(text.split("\n")));
  return { changes: { from: at, insert }, selection: { anchor: at + insert.length } };
}

/** `state` with the caret where a break in styled text goes, for a paste of lines. */
function atLineBreak(state: EditorState, text: string): EditorState {
  const { main, ranges } = state.selection;
  if (!main.empty || ranges.length > 1 || !text.includes("\n") || inCode(state, main.head)) return state;
  const site = lineBreakSite(state, main.head);
  return site === main.head ? state : state.update({ selection: { anchor: site }, filter: false }).state;
}

/** The paste of `text`, which this editor copied from `from`; null for text
 *  whose start tells nothing. */
export function pasteCopied(state: EditorState, text: string, copied: string): TransactionSpec | null {
  const from = copied === LINE_OF_CODE ? LINE : copied;
  // As it is written, this text would join a drawn block it stands before.
  const beside = !text.endsWith("\n") || takesBlockBelow(text) ? pasteBesideBlock(state, from.startsWith(TEXT) ? countedFromOne(text) : text) : null;
  if (beside) return beside;
  if (from === MARKED) return pasteText(state, lineInText(state, text, from) ?? text, AS_MARKDOWN);
  if (from === "" || (!from.startsWith(CODE) && inCode(state, state.selection.main.from))) return null;
  const line = lineInText(state, text, from);
  if (line !== null) return pasteText(state, line, AS_MARKDOWN);
  const inPlace = pasteInPlace(atLineBreak(state, text), text, from);
  return inPlace ? { ...inPlace, userEvent: IN_PLACE } : pasteText(state, copied === LINE_OF_CODE ? text : pastedElsewhere(state, text, from));
}
