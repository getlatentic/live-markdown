/**
 * What goes when text is taken out, or replaced. Every span the reader sees
 * keeps its markers: one cut through is closed or opened at the cut, one left
 * without text goes whole, and two of a kind brought together become one.
 */

import type { EditorState } from "@codemirror/state";

import { closeMarker, FLANKING, type InlineSpan, inText, openMarker, spansTouching } from "../core/inlineSpan";
import { markersHidden } from "../core/markersHidden";
import { treeAt } from "../core/treeAt";
import { cutEdge, type Side } from "./cutEdge";
import { lineBreakSite } from "./lineBreak";

export interface Removal {
  from: number;
  to: number;
  insert: string;
  /** Where the caret goes: an offset into `insert`. */
  caret: number;
}

/** Whether the text of `a` can go on in `b`. Half of `[[note]]` names another
 *  note, so two of those stay two. Code goes on in code whatever its
 *  backticks: written side by side, theirs would be one longer marker. */
function sameKind(state: EditorState, a: InlineSpan, b: InlineSpan): boolean {
  if (a.name === "InlineCode" && b.name === "InlineCode") return true;
  const own = ({ part, ...span }: InlineSpan) => !part || (part.open === openMarker(state, span) && part.close === closeMarker(state, span));
  return a.name === b.name && own(a) && own(b) && openMarker(state, a) === openMarker(state, b) && closeMarker(state, a) === closeMarker(state, b);
}

const spacesAtEnd = (text: string): string => /[ \t]*$/.exec(text)![0];
const spacesAtStart = (text: string): string => /^[ \t]*/.exec(text)![0];

/** The new marker for `code` that starts in `a` and ends in `b`, whose own
 *  differ: one no run of backticks in it is as long as. */
function joinedFence(state: EditorState, a: InlineSpan, b: InlineSpan, code: string): string | null {
  if (openMarker(state, a) === openMarker(state, b)) return null;
  const runs = new Set(code.match(/`+/g)?.map((run) => run.length));
  const fences = [openMarker(state, a), openMarker(state, b)];
  return fences.find((fence) => !runs.has(fence.length)) ?? "`".repeat(Math.max(...runs) + 1);
}

/** A caret between a hidden backslash and its sign stands in front of both. */
function outOfEscape(state: EditorState, pos: number): number {
  const node = treeAt(state, pos).resolveInner(pos, 1);
  return node.name === "Escape" && node.from < pos ? node.from : pos;
}

interface Cut {
  start: number;
  end: number;
  /** The spans the cut ends and starts, inner first. */
  closing: InlineSpan[];
  opening: InlineSpan[];
  /** Two code spans the cut makes one. */
  code: { ended: InlineSpan; begun: InlineSpan } | null;
}

/** What taking `start` to `end` out does to the spans around it. Two of a
 *  kind that meet are one: the markers between them go, which can bring
 *  together two more inside them. */
function cutBetween(state: EditorState, start: number, end: number): Cut {
  for (;;) {
    const before = spansTouching(state, start).filter((span) => inText(span, start) || span.to === start);
    const after = spansTouching(state, end).filter((span) => inText(span, end) || span.from === end);
    const differ = before.findIndex((span, i) => i >= after.length || (span.from !== after[i].from && !sameKind(state, span, after[i])));
    const shared = differ < 0 ? before.length : differ;
    const [from, to] = before.slice(0, shared).reduce(
      ([low, high], span, i) => (span.from === after[i].from ? [low, high] : [Math.min(low, span.textTo), Math.max(high, after[i].textFrom)]),
      [start, end],
    );
    const joined = before.slice(0, shared).findIndex((span, i) => span.name === "InlineCode" && span.from !== after[i].from);
    if (from === start && to === end) {
      return {
        start,
        end,
        closing: before.slice(shared).reverse(),
        opening: after.slice(shared).reverse(),
        code: joined < 0 ? null : { ended: before[joined], begun: after[joined] },
      };
    }
    // Split code can have a space that kept its backticks apart (lineBreak.ts).
    start = joined >= 0 && /` $/.test(state.sliceDoc(from - 2, from)) ? from - 1 : from;
    end = joined >= 0 && state.sliceDoc(to, to + 2) === " `" ? to + 1 : to;
  }
}

/** `spans`, inner first, with those inside them whose markers follow theirs
 *  at the cut `at`, and where the innermost one's text ends or starts. */
function withThoseInside(state: EditorState, spans: readonly InlineSpan[], at: number, side: Side): { spans: InlineSpan[]; at: number } {
  const all = [...spans];
  const [edge, textEdge] = side === "ends" ? (["to", "textTo"] as const) : (["from", "textFrom"] as const);
  const reached = (span: InlineSpan) => (side === "ends" ? Math.min(at, span[textEdge]) : Math.max(at, span[textEdge]));
  for (const span of spans) at = reached(span);
  for (;;) {
    const inside = all[0] && spansTouching(state, at).find((span) => span[edge] === at && !all.some((each) => each.from === span.from));
    if (!inside) return { spans: all, at };
    all.unshift(inside);
    at = reached(inside);
  }
}

/** The first character of `markers` that is not `char`: markers written with
 *  one character run together. */
const firstPast = (markers: string, char: string): string => [...markers].find((each) => each !== char) ?? "";

/** `text` in place of `from` to `to`. */
export function removal(state: EditorState, from: number, to: number, text = ""): Removal {
  if (!markersHidden(state)) return { from, to, insert: text, caret: text.length };
  from = outOfEscape(state, from);
  to = Math.max(from, outOfEscape(state, to));
  // Text typed over the whole of a bold word is bold; with none, the bold goes.
  const staying = text === "" ? [] : spansTouching(state, from).filter((span) => inText(span, from));
  const site = text === "" ? lineBreakSite(state, from) : from;
  const cut = cutBetween(state, site, Math.max(site, lineBreakSite(state, to, staying)));
  const { code } = cut;
  // A span that ends at the cut is closed there again: what follows it changes.
  const { spans: closing, at: start } = withThoseInside(state, cut.closing, cut.start, "ends");
  const { spans: opening, at: end } = withThoseInside(state, cut.opening, cut.end, "starts");
  const endsCut = (span: InlineSpan) => inText(span, cut.start);
  const startsCut = (span: InlineSpan) => inText(span, cut.end);

  const tail = state.sliceDoc(end, state.doc.lineAt(end).to);
  const openers = [...opening].reverse().map((span) => openMarker(state, span)).join("");
  // Bold cannot start or end with a space, so those go outside its markers.
  const spaceAfter = opening.some((span) => FLANKING.has(span.name)) ? spacesAtStart(tail) : "";
  const fence = code && joinedFence(state, code.ended, code.begun, state.sliceDoc(code.ended.textFrom, start) + text + state.sliceDoc(end, code.begun.textTo));

  const closed = (typed: string, spaces: string, after: string) =>
    cutEdge(state, {
      at: start - spaces.length,
      side: "ends",
      spans: closing,
      goesThrough: endsCut,
      typed,
      beyond: (char) => (spaces + after + spaceAfter).slice(0, 1) || firstPast(openers, char) || tail.slice(0, 1),
      fence: code && fence ? { span: code.ended, marker: fence } : undefined,
    });
  // Text goes on in the spans it is typed in, where it can end them.
  const goesOn = text !== "" && !text.includes("\n") && text.trim() === text && closing.every(endsCut);
  const typedIn = goesOn ? closed(text, "", "") : null;
  const spaceBefore = !typedIn && closing.some((span) => FLANKING.has(span.name)) ? spacesAtEnd(state.sliceDoc(state.doc.lineAt(start).from, start)) : "";
  const left = typedIn ?? closed("", spaceBefore, text)!;

  const between = (typedIn ? "" : spaceBefore + text) + spaceAfter;
  const lastOfText = left.text.slice(0, left.text.length - left.markers.length).slice(-1) || state.sliceDoc(left.outer - 1, left.outer);
  const right = cutEdge(state, {
    at: end + spaceAfter.length,
    side: "starts",
    spans: opening,
    goesThrough: startsCut,
    beyond: (char) => between.slice(-1) || firstPast([...left.markers].reverse().join(""), char) || lastOfText,
    fence: code && fence ? { span: code.begun, marker: fence } : undefined,
  })!;

  // A caret that stood in bold stays in what is left of it.
  const { empty, head: caretWas } = state.selection.main;
  const staysIn = text === "" && spaceAfter === "" && opening.some((span) => inText(span, empty ? caretWas : from));
  const inLeft = left.text.length - left.cutMarkers;
  const caret = staysIn ? left.text.length + spaceBefore.length + right.cutMarkers : typedIn || !(spaceBefore + text) ? inLeft : left.text.length + spaceBefore.length + text.length;
  return trimmed(state, { from: left.outer, to: right.outer, insert: left.text + between + right.text, caret });
}

/** `from` to `to` as markdown of its own: a span it cuts through is opened
 *  and closed in it. */
export function excerpt(state: EditorState, from: number, to: number): string {
  if (!markersHidden(state)) return state.sliceDoc(from, to);
  const inside = (span: InlineSpan) => inText(span, from) && inText(span, to);
  const open = spansTouching(state, from).filter((span) => inText(span, from) && !inside(span)).map((span) => openMarker(state, span));
  const close = spansTouching(state, to).filter((span) => inText(span, to) && !inside(span)).reverse().map((span) => span.part?.close ?? closeMarker(state, span));
  return open.join("") + state.sliceDoc(from, to) + close.join("");
}

/** Without what the edit would write again as it stands. */
function trimmed(state: EditorState, { from, to, insert, caret }: Removal): Removal {
  const old = state.sliceDoc(from, to);
  let same = 0;
  while (same < caret && same < old.length && old[same] === insert[same]) same += 1;
  let kept = 0;
  while (kept < insert.length - caret && kept < old.length - same && old[old.length - 1 - kept] === insert[insert.length - 1 - kept]) kept += 1;
  return { from: from + same, to: to - kept, insert: insert.slice(same, insert.length - kept), caret: caret - same };
}
