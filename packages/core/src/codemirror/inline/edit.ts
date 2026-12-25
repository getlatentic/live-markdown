/**
 * An edit of styled text in the document: read the blocks it touches, edit
 * their text, write it back.
 */

import type { EditorState } from "@codemirror/state";

import { type InlineSpan, inText } from "../core/inlineSpan";
import { markersHidden } from "../core/markersHidden";
import { treeAt } from "../core/treeAt";
import { sameEnd, sameStart } from "./alike";
import { blocksOf, readsAt } from "./block";
import { checked } from "./checked";
import { followed, type Inline, replaced, type Style } from "./model";
import { print, settled } from "./print";
import type { Read } from "./read";

export interface Replacement {
  from: number;
  to: number;
  insert: string;
  /** Where the caret goes: an offset into `insert`. */
  caret: number;
}

const BREAK: Inline = { text: "\n", covers: [], atoms: [] };

/** A caret between a hidden backslash and its sign stands in front of both. */
function outOfEscape(state: EditorState, pos: number): number {
  const node = treeAt(state, pos).resolveInner(pos, 1);
  return node.name === "Escape" && node.from < pos ? node.from : pos;
}

/** `text` in place of `from` to `to`, with no marker left without its pair. */
export function replaceStyled(state: EditorState, from: number, to: number, text = ""): Replacement {
  if (!markersHidden(state)) return { from, to, insert: text, caret: text.length };
  from = outOfEscape(state, from);
  to = Math.max(from, outOfEscape(state, to));
  const { first, last, left, right } = blocksOf(state, from, to);
  // What stands between two blocks goes with the edit: a break stands for it.
  const whole = last === first ? left.inline : followed(followed(left.inline, BREAK), right.inline);
  const start = left.offsetOf(from);
  const end = right.offsetOf(to) + (last === first ? 0 : left.inline.text.length + BREAK.text.length);
  const wanted = replaced(whole, start, end, text);

  const reads = readsAt(state, first, last);
  const written = checked(wanted, reads) ?? { ...print(settled(wanted)), inline: settled(wanted) };
  const seam = seamIn(wanted, written.inline, start + text.length);
  const caret = written.after(seam) + passed(state, written.inline, seam, left, right, from, to, text);
  return trimmed(state, { from: first.from, to: last.to, insert: written.source, caret });
}

/** Where each character of `wanted` is in `written`, which may have more
 *  backslashes. */
export function placesIn(wanted: Inline, written: Inline): number[] {
  const places: number[] = [];
  let offset = 0;
  for (const char of wanted.text.split("")) {
    while (written.text[offset] !== char) offset += 1;
    places.push(offset);
    offset += 1;
  }
  return places;
}

/** Where `written` goes on after the first `at` characters of `wanted`. */
export const seamIn = (wanted: Inline, written: Inline, at: number): number => (at === 0 ? 0 : placesIn(wanted, written)[at - 1] + 1);

/** How far the caret goes past the markers at `seam`: out of the spans it was
 *  behind, and into those it was in. */
function passed(state: EditorState, inline: Inline, seam: number, left: Read, right: Read, from: number, to: number, text: string): number {
  const styles = ({ spans, inline: { covers } }: Read, test: (span: InlineSpan) => boolean): Set<Style> => new Set(spans.flatMap((span, i) => (test(span) ? [covers[i].style] : [])));
  const behind = styles(left, (span) => span.to <= from);
  const { empty, head } = state.selection.main;
  const within = text === "" ? styles(right, (span) => inText(span, to) && inText(span, empty ? head : from)) : new Set<Style>();
  const closing = inline.covers.filter((cover) => cover.to === seam).reverse();
  const opening = inline.covers.filter((cover) => cover.from === seam);
  let length = 0;
  const stay = closing.findIndex(({ style }) => !behind.has(style));
  for (const { style } of stay < 0 ? closing : closing.slice(0, stay)) length += style.close.length;
  if (!opening.some(({ style }) => within.has(style))) return length;
  length = closing.reduce((sum, { style }) => sum + style.close.length, 0);
  for (const { style } of opening) if (within.has(style)) length += style.open.length;
  return length;
}

/** Without what the edit would write again as it stands. */
export function trimmed(state: EditorState, { from, to, insert, caret }: Replacement): Replacement {
  const old = state.sliceDoc(from, to);
  const same = sameStart(old, insert, caret);
  const kept = sameEnd(old, insert, Math.min(insert.length - caret, old.length - same));
  return { from: from + same, to: to - kept, insert: insert.slice(same, insert.length - kept), caret: caret - same };
}
