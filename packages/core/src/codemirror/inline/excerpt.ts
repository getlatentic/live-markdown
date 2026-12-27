/** A part of the note taken for elsewhere, by copy, cut or drag: what the
 *  reader saw, in the styles it was seen in. */

import type { EditorState } from "@codemirror/state";

import { closingFrom } from "../core/closingHashes";
import { inText } from "../core/inlineSpan";
import { lineStructure, nestedMarkersEnd } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { treeAt } from "../core/treeAt";
import { type Block, blocksOf, readsAt } from "./block";
import { checked } from "./checked";
import { type Replacement, seamIn, trimmed } from "./edit";
import { type Inline, inserted, merged, part } from "./model";
import { print, settled } from "./print";

/** Where the text of the line `pos` is on starts, behind its markers and its
 *  indent; the line's start in code and where it has no text. */
function textStart(state: EditorState, pos: number): number {
  const line = state.doc.lineAt(pos);
  const structure = lineStructure(state, line);
  if (structure.inCode) return line.from;
  const end = nestedMarkersEnd(state, line, structure);
  const indent = state.sliceDoc(end, line.to).search(/\S/);
  return end + Math.max(0, indent);
}

/** `from` to `to` as markdown of its own. Markers at either end that stand in
 *  front of a line's text are taken as they are written. The hashes a heading
 *  ends in stay behind where the marker it starts with does. */
export function excerpt(state: EditorState, from: number, to: number): string {
  if (!markersHidden(state)) return state.sliceDoc(from, to);
  const start = textStart(state, from);
  const line = state.doc.lineAt(from);
  const closing = from < start ? null : closingFrom(state, line);
  if (closing !== null && from <= closing && closing < to) {
    const below = to <= line.to ? "" : state.sliceDoc(line.to, line.to + 1) + excerpt(state, line.to + 1, to);
    return textExcerpt(state, from, closing) + below;
  }
  const end = to <= textStart(state, to) ? state.doc.lineAt(to).from - 1 : to;
  if (end <= start && (from < start || end < to)) return state.sliceDoc(from, to);
  if (from < start || end < to) return state.sliceDoc(from, Math.max(from, start)) + textExcerpt(state, Math.max(from, start), end) + state.sliceDoc(end, to);
  return textExcerpt(state, from, to);
}

function textExcerpt(state: EditorState, from: number, to: number): string {
  const { first, last, left, right } = blocksOf(state, from, to);
  const source = (inline: Inline, block: Block) => (block.isText ? (checked(inline, readsAt(state, block), { exact: true, lossy: true }) ?? print(settled(inline))).source : inline.text);
  if (first === last) return source(part(left.inline, left.offsetOf(from), right.offsetOf(to)), first);
  const { inline } = left;
  return source(part(inline, left.offsetOf(from), inline.text.length), first) + state.sliceDoc(first.to, last.from) + source(part(right.inline, 0, right.offsetOf(to)), last);
}

/** The styled text from `from` to `to`, or null where it is not in one block. */
export function styledExcerpt(state: EditorState, from: number, to: number): Inline | null {
  const { first, last, left } = blocksOf(state, from, to);
  to = Math.max(from, Math.min(to, closingFrom(state, state.doc.lineAt(from)) ?? to));
  return first === last && first.isText ? part(left.inline, left.offsetOf(from), left.offsetOf(to)) : null;
}

const LITERAL: ReadonlySet<string> = new Set(["FencedCode", "CodeBlock", "HTMLBlock"]);

export interface Dropped {
  /** Its caret stands behind the piece. */
  change: Replacement;
  /** Where the piece starts, once it is in. */
  start: number;
}

/** Whether markers are text at `pos`: in code and in HTML. */
function isLiteral(state: EditorState, pos: number): boolean {
  for (let node: { name: string; parent: unknown } | null = treeAt(state, pos).resolveInner(pos, 1); node; node = node.parent as typeof node) {
    if (LITERAL.has(node.name)) return true;
  }
  return false;
}

/** `piece` put in at `at`, in the styles it has and those it lands in. Null
 *  where no markdown says it. */
export function dropStyled(state: EditorState, at: number, piece: Inline): Dropped | null {
  if (isLiteral(state, at)) return { change: { from: at, to: at, insert: piece.text, caret: piece.text.length }, start: at };
  const { first, left } = blocksOf(state, at, at);
  const { inline, spans, offsetOf } = left;
  const start = offsetOf(at);
  const end = start + piece.text.length;
  const into = inserted(inline, start, piece.text, (i) => inText(spans[i], at));
  const wanted = merged(into, start, piece);
  const written = checked(wanted, readsAt(state, first), { lossy: true });
  if (!written) return null;
  const caret = written.after(seamIn(wanted, written.inline, end));
  const change = trimmed(state, { from: first.from, to: first.to, insert: written.source, caret });
  return { change, start: first.from + written.before(seamIn(wanted, written.inline, start)) };
}
