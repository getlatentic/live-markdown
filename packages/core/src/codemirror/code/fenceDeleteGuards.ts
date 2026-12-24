/**
 * Fence walls for deletion (interaction-spec §12.1–.3).
 *
 * Fence lines are structure, not text: a character-level join that merges a
 * fence line with its neighbor corrupts the pair — content becomes the
 * opener's invisible info string, or the closer gains trailing text and
 * stops closing, re-pairing the opener with a later fence and swallowing
 * unrelated content. The delete normalizer consults these guards whenever a
 * Backspace/Delete would cross a line boundary; they answer with the §12
 * behavior (wall, park, plain code-line join, or whole-block deletion) and
 * report whether they handled the press.
 */

import { EditorSelection, type EditorState, type Line } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { blockPrefixEnd } from "../core/lineStructure";
import { takeBlankLineAboveCode } from "./codeBlankLine";
import { fenceAt } from "./fenceAutoClose";

interface BlockInfo {
  openerLine: { number: number; to: number };
  closerLine: { number: number; from: number } | null;
  /** First/last content positions (line-granular). */
  contentFrom: number;
  contentTo: number;
  contentEmpty: boolean;
}

type FenceNode = NonNullable<ReturnType<typeof fenceAt>>;

function blockInfo(state: EditorState, node: FenceNode): BlockInfo {
  const marks = node.getChildren("CodeMark");
  const openerLine = state.doc.lineAt(node.from);
  const closerMark = marks.length >= 2 ? marks[marks.length - 1] : null;
  const closerLine = closerMark ? state.doc.lineAt(closerMark.from) : null;
  const contentFrom = Math.min(openerLine.to + 1, node.to);
  const contentTo = closerLine ? Math.max(closerLine.from - 1, contentFrom) : node.to;
  const contentEmpty = state.doc.sliceString(contentFrom, contentTo).trim() === "";
  return { openerLine, closerLine, contentFrom, contentTo, contentEmpty };
}

function park(view: EditorView, pos: number): true {
  view.dispatch({
    selection: EditorSelection.cursor(pos),
    scrollIntoView: true,
    userEvent: "select",
  });
  return true;
}

function deleteWholeBlock(view: EditorView, node: FenceNode, userEvent: string): true {
  const { doc } = view.state;
  const opener = doc.lineAt(node.from);
  const alone = /^[ \t>]*$/.test(doc.sliceString(opener.from, node.from));
  // A fence after a list marker leaves the marker's line where it stands,
  // so the line break after the block stays with it.
  const from = alone ? opener.from : node.from;
  const takesLine = alone && node.to < doc.length;
  // One bounding newline goes with a block that stands alone, so no empty
  // line is left behind; the block's own indent and quote marks go too.
  const to = takesLine ? node.to + 1 : node.to;
  const start = alone && node.to >= doc.length && node.from > 0 ? from - 1 : from;
  view.dispatch({
    changes: { from: start, to, insert: "" },
    selection: EditorSelection.cursor(start),
    scrollIntoView: true,
    userEvent,
  });
  return true;
}

/** Join `lower` onto the line above it: the line break goes, and so do
 *  the quote marks `lower` starts with. Under a blank line `lower` keeps
 *  them, and the blank line goes. */
function joinNewline(view: EditorView, lower: Line, userEvent: "delete.forward" | "delete.backward"): true {
  const at = lower.from - 1;
  const direction = userEvent === "delete.forward" ? "forward" : "backward";
  if (takeBlankLineAboveCode(view, view.state.doc.lineAt(at), lower, direction)) return true;
  view.dispatch({
    changes: { from: at, to: blockPrefixEnd(view.state, lower), insert: "" },
    selection: EditorSelection.cursor(at),
    scrollIntoView: true,
    userEvent,
  });
  return true;
}

/** Backspace whose deletion would cross upward out of `line`. True when the
 * press was handled (edit, park, or deliberate wall no-op). */
export function fenceBackspaceGuard(view: EditorView, pos: number): boolean {
  const { state } = view;
  const line = state.doc.lineAt(pos);
  if (line.from === 0) return false;
  const prevLine = state.doc.lineAt(line.from - 1);

  const inside = fenceAt(state, pos);
  if (inside) {
    const info = blockInfo(state, inside);
    if (line.number === info.openerLine.number) {
      // Caret on the opener line: joining it onto the prose above dissolves
      // the fence. Move up instead.
      return park(view, prevLine.to);
    }
    if (info.closerLine && line.number === info.closerLine.number) {
      // Caret on the closer line: pulling it up corrupts the pair.
      return park(view, prevLine.to);
    }
    if (prevLine.number === info.openerLine.number) {
      // §12.1 — first content line: the wall is solid; an effectively empty
      // block collapses whole instead.
      if (info.contentEmpty) return deleteWholeBlock(view, inside, "delete.backward");
      return true;
    }
    // Interior code lines join plainly — never through blockPrefixLength,
    // which would eat code that merely looks like a list marker.
    return joinNewline(view, line, "delete.backward");
  }

  const prevFence = fenceAt(state, prevLine.to);
  if (prevFence) {
    const info = blockInfo(state, prevFence);
    if (info.closerLine && prevLine.number === info.closerLine.number) {
      // §12.2 — approaching from below: park at the content end (or collapse
      // an empty block whole).
      if (info.contentEmpty) return deleteWholeBlock(view, prevFence, "delete.backward");
      return park(view, info.contentTo);
    }
  }
  return false;
}

/** Forward-delete whose deletion would cross downward out of `line`. */
export function fenceDeleteGuard(view: EditorView, pos: number): boolean {
  const { state } = view;
  const line = state.doc.lineAt(pos);
  if (line.to >= state.doc.length) return false;
  const nextLine = state.doc.lineAt(line.to + 1);

  // A caret in front of an opening fence, past its container's marks, is
  // on the fence's line too.
  const inside = fenceAt(state, pos) ?? fenceAt(state, line.to);
  if (inside) {
    const info = blockInfo(state, inside);
    if (line.number === info.openerLine.number) {
      // Caret on the opener: pulling content up makes it the invisible info
      // string. Step into the block, at its code, instead.
      return park(view, blockPrefixEnd(state, nextLine));
    }
    if (info.closerLine && line.number === info.closerLine.number) {
      return park(view, nextLine.from);
    }
    if (info.closerLine && nextLine.number === info.closerLine.number) {
      // §12.1 mirror — last content line.
      if (info.contentEmpty) return deleteWholeBlock(view, inside, "delete.forward");
      return true;
    }
    return joinNewline(view, nextLine, "delete.forward");
  }

  const nextFence = fenceAt(state, Math.min(nextLine.to, state.doc.length));
  if (nextFence && state.doc.lineAt(nextFence.from).number === nextLine.number) {
    const info = blockInfo(state, nextFence);
    // §12.2 mirror — approaching from above: park at the content start.
    if (info.contentEmpty) return deleteWholeBlock(view, nextFence, "delete.forward");
    return park(view, info.contentFrom);
  }
  return false;
}
