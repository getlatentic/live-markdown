/**
 * Text put on the line that opens a code block. In front of the fence it goes
 * in the code, as it does in front of any hidden marker. Behind it one word is
 * the language, and anything else is code: as a language, its first line would
 * leave the code, and a backtick in it would end the block.
 */

import type { EditorState } from "@codemirror/state";

import { codeLines, type Fence, fenceOn } from "./replaceAcross";

const LANGUAGE = /^[^\s`~]+$/;
const FENCE_RUN = /```|~~~/;

export interface PutInCode {
  from: number;
  insert: string;
  /** Where in `insert` the caret goes. */
  caret: number;
}

/** The block that the line of `pos` opens. */
export function fenceOpenedOn(state: EditorState, pos: number): Fence | null {
  const line = state.doc.lineAt(pos);
  // The tree is read for a line that can be a fence alone.
  const fence = FENCE_RUN.test(line.text) ? fenceOn(state, line) : null;
  return fence?.opener.number === line.number ? fence : null;
}

/** `text` as the first of the code in `fence`. */
export function firstInCode(state: EditorState, fence: Fence, text: string): PutInCode {
  const isLineBelow = fence.codeFrom === fence.opener.to || state.sliceDoc(fence.codeFrom, state.doc.lineAt(fence.codeFrom).to).trim() === "";
  // The line there is has its own break.
  const lines = codeLines(state, fence, isLineBelow ? text.replace(/\n$/, "") : text);
  return { from: fence.codeFrom, insert: lines, caret: lines.length };
}

/** `text` pasted at `pos` where that is on the line that opens a code block;
 *  null anywhere else, for a language, and for whole lines in front of it. */
export function pastedOnOpener(state: EditorState, pos: number, text: string): PutInCode | null {
  const fence = fenceOpenedOn(state, pos);
  if (!fence || (pos <= fence.from && text.endsWith("\n"))) return null;
  const isBlank = /^[>\s]*$/.test(state.sliceDoc(fence.codeFrom, fence.codeTo));
  const isLanguage = LANGUAGE.test(text) && pos >= fence.markTo && (fence.closer === null || isBlank);
  return isLanguage ? null : firstInCode(state, fence, text);
}
