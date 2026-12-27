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
import { type Cover, followed, type Inline, isPlain, merged, part, replaced, type Style } from "./model";
import { print, settled } from "./print";
import { drawnWhole, type Read } from "./read";

export interface Replacement {
  from: number;
  to: number;
  insert: string;
  /** Where the caret goes: an offset into `insert`. */
  caret: number;
}

const BREAK: Inline = { text: "\n", covers: [], atoms: [] };

/** A caret between a hidden backslash and its sign stands in front of both. */
export function outOfEscape(state: EditorState, pos: number): number {
  const node = treeAt(state, pos).resolveInner(pos, 1);
  return node.name === "Escape" && node.from < pos ? node.from : pos;
}

/** `from` to `to` with all of a formula or a footnote that it takes a part of
 *  together with what is beside it. */
function withWholes(state: EditorState, from: number, to: number): { from: number; to: number } {
  const wholes = [from, to].flatMap((pos) => drawnWhole(state, state.doc.lineAt(pos).from, state.doc.lineAt(pos).to));
  for (const whole of wholes) {
    if (whole.from < from && from < whole.to && whole.to < to) from = whole.from;
    if (from < whole.from && whole.from < to && to < whole.to) to = whole.to;
  }
  return { from, to };
}

/** `text` in place of `from` to `to`, with no marker left without its pair. */
export function replaceStyled(state: EditorState, from: number, to: number, text = ""): Replacement {
  if (!markersHidden(state)) return { from, to, insert: text, caret: text.length };
  from = outOfEscape(state, from);
  to = Math.max(from, outOfEscape(state, to));
  if (from < to) ({ from, to } = withWholes(state, from, to));
  const { first, last, left, right } = blocksOf(state, from, to);
  // What stands between two blocks goes with the edit: a break stands for it.
  const whole = last === first ? left.inline : followed(followed(left.inline, BREAK), right.inline);
  const start = left.offsetOf(from);
  const end = right.offsetOf(to) + (last === first ? 0 : left.inline.text.length + BREAK.text.length);
  const reads = readsAt(state, first, last);
  // One character is a letter; more is markdown, as a paste is.
  const isLink = (cover: Cover) => cover.style.name === "Link";
  const read = first.isText && last.isText && text.length > 1 ? reads(text) : null;
  const nestsLink = read?.covers.some(isLink) && whole.covers.some((cover) => isLink(cover) && cover.from <= start && start < cover.to);
  const inPlain = whole.covers.some(({ style, from: a, to: b }) => isPlain(style) && a <= start && start < b) || whole.atoms.some((atom) => atom.from < start && start < atom.to);
  // Code pasted in code is more of it.
  const isCode = inPlain && read?.covers.length === 1 && read.covers[0].style.name === "InlineCode" && read.covers[0].to - read.covers[0].from === read.text.length;
  const piece = read && !nestsLink && !inPlain ? read : { text: isCode ? read.text : text, covers: [], atoms: [] };
  let wanted = merged(replaced(whole, start, end, piece.text), start, piece);

  const typed = { from: start, to: start + piece.text.length };
  const allowed = { typed, lossy: true };
  let written = checked(wanted, reads, allowed);
  if (!written && text.includes("\n")) {
    // Lines that no style can go on past: what is in front of them and what
    // is behind them each keep their own.
    wanted = followed(followed(part(whole, 0, start), piece), part(whole, end, whole.text.length));
    written = checked(wanted, reads, allowed);
  }
  written ??= { ...print(settled(wanted)), inline: settled(wanted) };
  const seam = seamIn(wanted, written.inline, typed.to);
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
