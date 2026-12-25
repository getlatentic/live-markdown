/**
 * Read styled text off the syntax tree: the text of a block without its
 * markers, and what each style covers.
 */

import type { EditorState } from "@codemirror/state";

import { closeMarker, type InlineSpan, openMarker, spansIn } from "../core/inlineSpan";
import type { NodeLike } from "../core/paint";
import { treeAt } from "../core/treeAt";
import type { Cover, Inline, Style } from "./model";

const ATOMS: ReadonlySet<string> = new Set(["Escape", "Entity", "Image", "Autolink", "URL", "HTMLTag", "HardBreak", "QuoteMark", "ListMark", "TaskMarker", "HeaderMark", "Comment", "ProcessingInstruction"]);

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

  const offsetOf = (pos: number) => pos - from - hidden.reduce((length, marker) => length + Math.max(0, Math.min(pos, marker.to) - marker.from), 0);
  const covers = spans.map((span): Cover => ({ style: styleOf(state, span), from: offsetOf(span.textFrom), to: offsetOf(span.textTo) }));
  return { inline: { text, covers, atoms: atomsIn(state, from, to, spans).map((atom) => ({ from: offsetOf(atom.from), to: offsetOf(atom.to) })) }, spans, offsetOf };
}

function styleOf(state: EditorState, span: InlineSpan): Style {
  const written = { name: span.name, open: openMarker(state, span), close: closeMarker(state, span) };
  if (!span.part || (span.part.open === written.open && span.part.close === written.close)) return written;
  return span.name === "Link" ? { ...written, part: { name: span.name, ...span.part } } : { ...written, alone: true };
}

function atomsIn(state: EditorState, from: number, to: number, spans: readonly InlineSpan[]): { from: number; to: number }[] {
  const atoms: { from: number; to: number }[] = [];
  treeAt(state, to).iterate({
    from,
    to,
    enter: (node) => {
      if (!ATOMS.has((node as unknown as NodeLike).name)) return true;
      const inMarker = spans.some((span) => (span.from <= node.from && node.to <= span.textFrom) || (span.textTo <= node.from && node.to <= span.to));
      if (!inMarker && node.from >= from && node.to <= to) atoms.push({ from: node.from, to: node.to });
      return false;
    },
  });
  return atoms;
}
