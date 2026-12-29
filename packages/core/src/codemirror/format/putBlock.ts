/** Where a block that is asked for at a place goes: the lines that make room
 *  for it, whatever the block is. */

import { type ChangeSpec, EditorSelection, type EditorState, type Line } from "@codemirror/state";
import type { Command } from "@codemirror/view";

import { drawnBlocks } from "../core/drawnBlocks";
import { caretToEditor } from "../core/heldInput";
import { blockPrefixEnd, lineStructure } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { treeAt } from "../core/treeAt";
import { breakStyled } from "../inline/break";
import { fencedCodeAt, isUnclosed, wholeAround } from "./blocksAround";

/** A list item with a marker and nothing after it. */
function isEmptyItem(state: EditorState, line: Line): boolean {
  const { list, quote, inCode } = lineStructure(state, line);
  return !!list && !quote && !inCode && state.sliceDoc(blockPrefixEnd(state, line), line.to).trim() === "";
}

/** The end of the formula or the diagram drawn over `line`. */
function drawnEnd(state: EditorState, line: Line): number | null {
  if (!markersHidden(state)) return null;
  let end: number | null = null;
  for (const blocks of state.facet(drawnBlocks)) {
    blocks(state).between(line.from, line.to, (from, to, { spec }) => {
      if (spec.block === true && from <= line.to && line.from <= to) end = Math.max(end ?? to, to);
    });
  }
  return end;
}

/** The line a block asked for at `pos` goes on or under: the caret's line, or
 *  the last one of the block it is in. Null in code with no
 *  closing fence, or in a comment with no end, where nothing can go below. */
function anchorLine(state: EditorState, pos: number): Line | null {
  const line = state.doc.lineAt(pos);
  const block = fencedCodeAt(state, line.to);
  if (block) return block.marks.length > 1 ? state.doc.lineAt(block.to) : null;
  const whole = wholeAround(state, line.to);
  if (whole && isUnclosed(state, whole)) return null;
  return state.doc.lineAt(drawnEnd(state, line) ?? whole?.to ?? pos);
}

const LITERAL = /^(?:FencedCode|InlineCode|CodeBlock|HTMLBlock|CommentBlock|ProcessingInstructionBlock)$/;

/** Whether the sign behind `pos` is text, and no part of code, HTML or a formula. */
export function isProse(state: EditorState, pos: number): boolean {
  let node: { readonly name: string; readonly parent: unknown } | null = treeAt(state, pos).resolveInner(pos, 1);
  for (; node; node = node.parent as typeof node) if (LITERAL.test(node.name)) return false;
  return drawnEnd(state, state.doc.lineAt(pos)) === null;
}

export interface PutBlock {
  readonly changes: ChangeSpec;
  /** Where the block starts in the note after the changes. */
  readonly start: number;
}

/**
 * The changes that put the lines `block` in at `pos`. It takes the place of a
 * blank line or an empty list item, and goes under a line with text. A blank
 * line stands on each side that has text: without one a list or a quote above
 * takes the block in as more of its own text, and a line below can be read as
 * more of the block.
 */
export function putBlock(state: EditorState, pos: number, block: string): PutBlock | null {
  const line = anchorLine(state, pos);
  if (!line) return null;
  const replacesLine = line.text.trim().length === 0 || isEmptyItem(state, line);
  const hasText = (number: number): boolean => number >= 1 && number <= state.doc.lines && state.doc.line(number).text.trim() !== "";
  const prefix = replacesLine ? (hasText(line.number - 1) ? "\n" : "") : "\n\n";
  const suffix = hasText(line.number + 1) ? "\n" : "";
  // A style that goes on past the line ends in front of the block.
  const { inCode } = lineStructure(state, line);
  const ended = replacesLine || inCode ? { from: replacesLine ? line.from : line.to, to: line.to, before: "", after: "" } : breakStyled(state, line.to, line.to, true);
  return {
    changes: { from: ended.from, to: ended.to, insert: `${ended.before}${prefix}${block}${suffix}${ended.after}` },
    start: ended.from + ended.before.length + prefix.length,
  };
}

/** A command that puts `block` in and selects `selected` of it, counted from
 *  its start. */
export function insertBlock(block: string, selected: { from: number; to: number }, userEvent: string): Command {
  return (view) => {
    caretToEditor(view);
    const put = putBlock(view.state, view.state.selection.main.from, block);
    if (!put) return false;
    view.dispatch({
      changes: put.changes,
      selection: EditorSelection.range(put.start + selected.from, put.start + selected.to),
      scrollIntoView: true,
      userEvent,
    });
    return true;
  };
}
