/**
 * Read styled text off the syntax tree: the text of a block without its
 * markers, and what each style covers.
 */

import type { EditorState } from "@codemirror/state";

import { inlineScanRulesFacet } from "../core/inlineScan";
import { closeMarker, type InlineSpan, openMarker, spansIn } from "../core/inlineSpan";
import { inCode } from "../core/codeContext";
import { visitRange } from "../core/visitRange";
import { treeAt } from "../core/treeAt";
import type { Atom, Cover, Inline, Part, Style } from "./model";
import { countWhile, sums } from "./sums";

const ATOMS: ReadonlySet<string> = new Set(["Escape", "Entity", "Image", "URL", "HTMLTag", "HardBreak", "QuoteMark", "ListMark", "TaskMarker", "HeaderMark", "Comment", "ProcessingInstruction"]);

export interface Read {
  inline: Inline;
  /** The spans the covers were read from, in the same order. */
  spans: readonly InlineSpan[];
  /** The offset in the text of a position in the document: how much of the
   *  text stands in front of it. */
  offsetOf: (pos: number) => number;
}

/** The text of `from` to `to`, which holds each of its spans whole. */
export function read(state: EditorState, from: number, to: number): Read {
  const spans = spansIn(state, from, to);
  const hidden = spans.flatMap((span) => [{ from: span.from, to: span.textFrom }, { from: span.textTo, to: span.to }]).sort((a, b) => a.from - b.from);
  let text = "";
  let done = from;
  for (const marker of hidden) {
    text += state.sliceDoc(done, marker.from);
    done = marker.to;
  }
  text += state.sliceDoc(done, to);

  const hiddenIn = sums(hidden.map((marker) => marker.to - marker.from));
  const offsetOf = (pos: number) => {
    const past = countWhile(hidden.length, (i) => hidden[i].from < pos);
    const inLast = past > 0 ? Math.max(0, hidden[past - 1].to - pos) : 0;
    return pos - from - hiddenIn[past] + inLast;
  };
  const covers = spans.map((span): Cover => ({ style: styleOf(state, span), from: offsetOf(span.textFrom), to: offsetOf(span.textTo) }));
  return { inline: { text, covers, atoms: atomsIn(state, from, to, spans).map((atom) => ({ ...atom, from: offsetOf(atom.from), to: offsetOf(atom.to) })) }, spans, offsetOf };
}

function styleOf(state: EditorState, span: InlineSpan): Style {
  const written = { name: span.name, open: openMarker(state, span), close: closeMarker(state, span) };
  if (span.name === "Autolink") return { ...written, half: written, alone: true };
  if (!span.part || (span.part.open === written.open && span.part.close === written.close)) return written;
  const half = { name: span.name, ...span.part };
  return span.name === "Link" ? { ...written, half, edited: half } : { ...written, half, alone: true };
}

/** What a scan rule draws as one thing: a formula, a footnote. */
export function drawnWhole(state: EditorState, from: number, to: number): Part[] {
  const rules = state.facet(inlineScanRulesFacet).filter((rule) => !rule.text);
  const tree = treeAt(state, to);
  const found = rules.flatMap((rule) => [...state.sliceDoc(from, to).matchAll(rule.pattern)].map((match) => ({ from: from + match.index, to: from + match.index + match[0].length })));
  return found.filter((atom) => !inCode(tree, atom.from) && !inCode(tree, atom.to - 1));
}

function atomsIn(state: EditorState, from: number, to: number, spans: readonly InlineSpan[]): Atom[] {
  const atoms: Part[] = [];
  visitRange(treeAt(state, to), from, to, (node) => {
    if (!ATOMS.has(node.name)) return true;
    const inMarker = spans.some((span) => (span.from <= node.from && node.to <= span.textFrom) || (span.textTo <= node.from && node.to <= span.to));
    if (!inMarker && node.from >= from && node.to <= to) atoms.push({ from: node.from, to: node.to });
    return false;
  });
  // A formula and a footnote are drawn whole, so nothing in them is styled.
  const drawn = drawnWhole(state, from, to).map((atom) => ({ ...atom, drawn: true })).filter((atom) => spans.every((span) => atom.to <= span.from || span.to <= atom.from || (span.textFrom <= atom.from && atom.to <= span.textTo)));
  return [...atoms.filter((atom) => !drawn.some((whole) => whole.from <= atom.from && atom.to <= whole.to)), ...drawn].sort((a, b) => a.from - b.from);
}
