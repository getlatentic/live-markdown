/**
 * The text around an edit, as much of it as the edit can change, and how the
 * editor would read it written another way. Both cost what the text around
 * the edit costs, however long the note is.
 */

import { language } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";

import { spansTouching } from "../core/inlineSpan";
import { inlineScanRulesFacet } from "../core/inlineScan";
import { lineStructure } from "../core/lineStructure";
import { definedLabels, givenLabels } from "../core/linkResolution";
import type { NodeLike } from "../core/paint";
import { treeAt } from "../core/treeAt";
import { sameEnd, sameStart } from "./alike";
import type { Inline } from "./model";
import { read, type Read } from "./read";

/** Text from where its line's marks end to the end of a line. */
export interface Block {
  readonly from: number;
  readonly to: number;
  /** A paragraph, a heading or a cell: markers are read in it. */
  readonly isText: boolean;
  readonly isCell?: boolean;
  readonly isHeading?: boolean;
}

export interface Blocks {
  first: Block;
  last: Block;
  left: Read;
  right: Read;
}

const TEXT = /^(?:Paragraph|ATXHeading\d|Task|TableCell)$/;

/** How much of a long paragraph is read on each side of an edit. */
const REACH = 1000;

function textNode(state: EditorState, pos: number): NodeLike | null {
  const tree = treeAt(state, pos);
  for (const side of [-1, 1] as const) {
    for (let node = tree.resolveInner(pos, side) as unknown as NodeLike | null; node; node = node.parent) if (TEXT.test(node.name)) return node;
  }
  return null;
}

/** Where the text of the line `pos` is on starts, past the line's marks. */
export function textStart(state: EditorState, pos: number): number {
  const { headingInItem, heading, list, contentFrom } = lineStructure(state, state.doc.lineAt(pos));
  return (headingInItem ?? heading ?? list)?.markTo ?? contentFrom;
}

/** How far to look for a space. */
const MOST_LETTERS = 60;

const splitsPair = (state: EditorState, pos: number): boolean => /[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(state.sliceDoc(pos - 1, pos + 1));

const isSpace = (state: EditorState, pos: number): boolean => /\s/.test(state.sliceDoc(pos, pos + 1));

/** The first place from `pos` on, or back from it, that stands beside a space
 *  and in no style. A long line is read from one such place to another. */
function between(state: EditorState, pos: number, limit: number, step: -1 | 1): number {
  // Text can go on without a space, as Chinese does.
  for (let letters = 0; (limit - pos) * step > 0; ) {
    const span = crossed(state, pos);
    if (span) pos = step < 0 ? span.from : span.to;
    else if (isSpace(state, step < 0 ? pos - 1 : pos) || (letters > MOST_LETTERS && !splitsPair(state, pos))) return pos;
    else {
      pos += step;
      letters += 1;
    }
  }
  return limit;
}

/** The part of `node` that `from` to `to` can change. */
function around(state: EditorState, node: NodeLike, from: number, to: number): Block {
  if (node.name === "TableCell") return { from: node.from, to: node.to, isText: true, isCell: true };
  let start = textStart(state, Math.max(node.from, from - REACH));
  let end = state.doc.lineAt(Math.min(node.to, to + REACH)).to;
  // A style that reaches past an end is read whole.
  for (let span = crossed(state, start); span; span = crossed(state, start)) start = textStart(state, span.from);
  for (let span = crossed(state, end); span; span = crossed(state, end)) end = state.doc.lineAt(span.to).to;
  if (from - start > 2 * REACH) start = between(state, from - REACH, start, -1);
  if (end - to > 2 * REACH) end = between(state, to + REACH, end, 1);
  return { from: Math.min(start, from), to: Math.max(end, to), isText: true, isHeading: node.name.startsWith("ATXHeading") };
}

const crossed = (state: EditorState, pos: number) => spansTouching(state, pos).find((span) => span.from < pos && pos < span.to);

/** The text `from` to `to` is in, where one block holds it. */
export function blockAround(state: EditorState, from: number, to = from): Block {
  const node = textNode(state, from);
  if (node) return around(state, node, from, Math.min(to, state.doc.lineAt(node.to).to));
  const line = state.doc.lineAt(from);
  return { from: line.from, to: line.to, isText: false };
}

/** The blocks of text `from` and `to` are in, read. */
export function blocksOf(state: EditorState, from: number, to: number): Blocks {
  const first = blockAround(state, from, to);
  const own = to <= first.to ? first : blockAround(state, to);
  // Between the cells of a row the block is the line, which holds the cell too.
  const last = own !== first && !own.isText && own.from < first.to ? { ...own, from: first.to } : own;
  const left = read(state, first.from, first.to);
  return { first, last, left, right: last === first ? left : read(state, last.from, last.to) };
}

/** How the editor reads a source put in place of `first` to `last`. */
export function readsAt(state: EditorState, first: Block, last: Block = first): (source: string) => Inline {
  return first.isText && last.isText ? readsAlone(state, first.from) : readsInPlace(state, first.from, last.to);
}

const QUOTE_MARKS = /(?<=\n)(?:[ \t]*>)+/g;
/** A line in front, so that no line of the text can be the first of a list
 *  or of indented code: those cannot be in a paragraph. */
const LEAD = "x\n";
/** In front of text that starts inside its line. */
const LEAD_ON_LINE = "x ";

/** Markers are read a block at a time, so the text is read in a note of its
 *  own, with the grammar and the link names of `state`. */
function readsAlone(state: EditorState, from: number): (source: string) => Inline {
  const grammar = state.facet(language);
  const extensions: Extension = [grammar ? language.of(grammar) : [], state.facet(inlineScanRulesFacet).map((rule) => inlineScanRulesFacet.of(rule)), givenLabels.of(definedLabels(state))];
  const inQuote = lineStructure(state, state.doc.lineAt(from)).quote !== null;
  const lead = from > textStart(state, from) ? LEAD_ON_LINE : LEAD;
  return (source) => {
    const marks = inQuote ? [...source.matchAll(QUOTE_MARKS)] : [];
    const doc = lead + (inQuote ? source.replace(QUOTE_MARKS, (quote) => " ".repeat(quote.length)) : source);
    const { inline, offsetOf } = read(EditorState.create({ doc, extensions }), lead.length, doc.length);
    const text = marks.reduce((written, mark) => {
      const at = offsetOf(lead.length + mark.index);
      return written.slice(0, at) + mark[0] + written.slice(at + mark[0].length);
    }, inline.text);
    return { ...inline, text };
  };
}

/** Where the text is in code or HTML, that decides how it is read. Only what
 *  differs is replaced, so the parser goes over little more than that. */
function readsInPlace(state: EditorState, from: number, to: number): (source: string) => Inline {
  const old = state.sliceDoc(from, to);
  return (source) => {
    const same = sameStart(old, source);
    const kept = sameEnd(old, source, Math.min(old.length, source.length) - same);
    const changes = { from: from + same, to: to - kept, insert: source.slice(same, source.length - kept) };
    return read(state.update({ changes }).state, from, from + source.length).inline;
  };
}
