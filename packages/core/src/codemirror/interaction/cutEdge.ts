/**
 * Where the marker of a cut span goes. Beside a cut, `**` can stand between
 * a sign and a letter, or beside a space, and there it is text (CommonMark's
 * flanking rule). It goes to the nearest place in the span's text where it is
 * a marker; a span with no such place loses its markers.
 */

import type { EditorState } from "@codemirror/state";

import { closeMarker, FLANKING, type InlineSpan, openMarker, spansTouching } from "../core/inlineSpan";
import type { NodeLike } from "../core/paint";
import { treeAt } from "../core/treeAt";

/** Which side of the cut a span's text is on: it ends or starts there. */
export type Side = "ends" | "starts";

export interface CutEdge {
  /** Where `text` ends away from the cut. */
  outer: number;
  /** The document from `outer` to the cut, its markers written. */
  text: string;
  /** The markers at the cut, in the order they are written. */
  markers: string;
  /** How long those of the spans the cut goes through are. */
  cutMarkers: number;
}

export interface CutPlace {
  at: number;
  side: Side;
  /** The spans to close, or open, at the cut, inner first. */
  spans: readonly InlineSpan[];
  /** Whether the cut goes through a span, rather than along its end. */
  goesThrough: (span: InlineSpan) => boolean;
  /** The character past the cut for a marker written with `char`. */
  beyond: (char: string) => string;
  /** Text written at the cut in the spans that end there. */
  typed?: string;
  /** The new marker of a code span that goes on past the cut in another. */
  fence?: { span: InlineSpan; marker: string };
}

interface Edit {
  from: number;
  to: number;
  insert: string;
}

interface Placed {
  span: InlineSpan;
  marker: string;
  at: number;
}

const SIGN = /[\p{P}\p{S}]/u;
const isSpace = (char: string): boolean => char === "" || /\s/.test(char);
const isLetter = (char: string): boolean => !isSpace(char) && !SIGN.test(char);

/** Whether a marker is one, by the character of its own text beside it and
 *  the one on its other side. */
const marksBetween = (own: string, other: string): boolean => !isSpace(own) && !(SIGN.test(own) && isLetter(other));

/** Write the markers of a cut's spans. Null where `typed` cannot stay in
 *  one of them. */
export function cutEdge(state: EditorState, cut: CutPlace): CutEdge | null {
  const { at, side, spans, goesThrough, beyond, typed = "", fence } = cut;
  const placed: Placed[] = [];
  const gone: InlineSpan[] = [];
  const edits: Edit[] = fence ? [{ ...farMarker(fence.span, side), insert: fence.marker }] : [];
  for (const span of spans) {
    const written = markerAtCut(state, span, side);
    const place = FLANKING.has(span.name) ? placeFor(state, span, written[0], cut, placed, gone) : at;
    if (place === "typed") return null;
    if (place === null) {
      gone.push(span);
      edits.push({ ...farMarker(span, side), insert: "" });
      continue;
    }
    // `_` is text beside a letter.
    const marker = written.startsWith("_") && isLetter(otherSide(state, place, cut, beyond("_"))) ? "*".repeat(written.length) : written;
    if (marker !== written) edits.push({ ...farMarker(span, side), insert: marker });
    placed.push({ span, marker, at: place });
  }
  const atCut = placed.filter((each) => each.at === at);
  const inOrder = side === "ends" ? atCut : [...atCut].reverse();
  if (typed) edits.push({ from: at, to: at, insert: typed });
  edits.push(...placed.map((each) => ({ from: each.at, to: each.at, insert: each.marker })));
  return {
    ...written(state, edits, at, side),
    markers: inOrder.map(({ marker }) => marker).join(""),
    cutMarkers: atCut.reduce((length, { span, marker }) => length + (goesThrough(span) ? marker.length : 0), 0),
  };
}

function markerAtCut(state: EditorState, span: InlineSpan, side: Side): string {
  return side === "ends" ? (span.part?.close ?? closeMarker(state, span)) : openMarker(state, span);
}

/** The span's marker at the end of its text away from the cut. */
const farMarker = (span: InlineSpan, side: Side): { from: number; to: number } =>
  side === "ends" ? { from: span.from, to: span.textFrom } : { from: span.textTo, to: span.to };

/** The character on the far side of a marker at `place`. */
function otherSide(state: EditorState, place: number, { at, side }: CutPlace, beyond: string): string {
  if (place === at) return beyond;
  return side === "ends" ? state.sliceDoc(place, place + 1) : state.sliceDoc(place - 1, place);
}

/** The place nearest the cut where a marker of `span` is one; null where the
 *  span has none, "typed" where only text in front of the typed text does. */
function placeFor(state: EditorState, span: InlineSpan, char: string, cut: CutPlace, inner: readonly Placed[], gone: readonly InlineSpan[]): number | "typed" | null {
  const { at, side, typed, beyond } = cut;
  const ends = side === "ends";
  let place = at;
  while ((typed && place === at) || (ends ? place > span.textFrom : place < span.textTo)) {
    // Markers of one character run together, so what counts is past them.
    const beside = [...inner].reverse().find((each) => each.at === place && !each.marker.startsWith(char));
    const text = typed && place === at ? typed.slice(-1) : ends ? state.sliceDoc(place - 1, place) : state.sliceDoc(place, place + 1);
    const removed = gone.find((each) => (ends ? each.textFrom : each.textTo) === place);
    if (removed) place = ends ? removed.from : removed.to;
    else if (marksBetween(beside ? beside.marker[0] : text, otherSide(state, place, cut, beyond(char)))) return place;
    else if (beside) place = ends ? beside.span.from : beside.span.to;
    else if (typed && place === at) return "typed";
    else place = pastWhatIsBeside(state, place, span, side);
  }
  return null;
}

/** Past the link, code, escape or other whole thing in `span` that ends or
 *  starts at `place`, or past one character. */
function pastWhatIsBeside(state: EditorState, place: number, span: InlineSpan, side: Side): number {
  const within = (from: number, to: number) => span.textFrom <= from && to <= span.textTo && (side === "ends" ? to : from) === place;
  let far = place;
  const reach = (from: number, to: number) => {
    if (within(from, to)) far = side === "ends" ? Math.min(far, from) : Math.max(far, to);
  };
  for (let node = treeAt(state, place).resolveInner(place, side === "ends" ? -1 : 1) as unknown as NodeLike | null; node; node = node.parent) reach(node.from, node.to);
  for (const other of spansTouching(state, place)) reach(other.from, other.to);
  if (far !== place) return far;
  const pair = side === "ends" ? state.sliceDoc(place - 2, place) : state.sliceDoc(place, place + 2);
  const length = /^[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(pair) ? 2 : 1;
  return side === "ends" ? place - length : place + length;
}

/** The document from the outermost of `edits` to the cut, with them made.
 *  At one place, a side's inner markers are nearer its text. */
function written(state: EditorState, edits: readonly Edit[], cut: number, side: Side): { outer: number; text: string } {
  const outer = edits.reduce((far, edit) => (side === "ends" ? Math.min(far, edit.from) : Math.max(far, edit.to)), cut);
  const inOrder = (side === "ends" ? [...edits] : [...edits].reverse()).sort((a, b) => a.from - b.from || a.to - b.to);
  let text = "";
  let pos = Math.min(outer, cut);
  for (const { from, to, insert } of inOrder) {
    text += state.sliceDoc(pos, from) + insert;
    pos = to;
  }
  return { outer, text: text + state.sliceDoc(pos, Math.max(outer, cut)) };
}
