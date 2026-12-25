/**
 * What goes when text is taken out, or replaced. Every span the reader sees
 * keeps its markers: one cut through is closed or opened at the cut, one left
 * without text goes whole, and two of a kind brought together become one.
 */

import type { EditorState } from "@codemirror/state";

import { closeMarker, FLANKING, type InlineSpan, inText, openMarker, spansTouching } from "../core/inlineSpan";
import { markersHidden } from "../core/markersHidden";
import { lineBreakSite } from "./lineBreak";

export interface Removal {
  from: number;
  to: number;
  insert: string;
  /** Where the caret goes: an offset into `insert`. */
  caret: number;
}

/** Whether the text of `a` can go on in `b`. Half of `[[note]]` names another
 *  note, so two of those stay two. */
function sameKind(state: EditorState, a: InlineSpan, b: InlineSpan): boolean {
  const own = ({ part, ...span }: InlineSpan) => !part || (part.open === openMarker(state, span) && part.close === closeMarker(state, span));
  return a.name === b.name && own(a) && own(b) && openMarker(state, a) === openMarker(state, b) && closeMarker(state, a) === closeMarker(state, b);
}

const spacesAtEnd = (text: string): string => /[ \t]*$/.exec(text)![0];
const spacesAtStart = (text: string): string => /^[ \t]*/.exec(text)![0];

/** `text` in place of `from` to `to`. */
export function removal(state: EditorState, from: number, to: number, text = ""): Removal {
  if (!markersHidden(state)) return { from, to, insert: text, caret: text.length };
  // Text typed over the whole of a bold word is bold; with none, the bold goes.
  const staying = text === "" ? [] : spansTouching(state, from).filter((span) => inText(span, from));
  let start = text === "" ? lineBreakSite(state, from) : from;
  let end = Math.max(start, lineBreakSite(state, to, staying));

  let closing: InlineSpan[];
  let opening: InlineSpan[];
  for (;;) {
    const before = spansTouching(state, start).filter((span) => inText(span, start) || span.to === start);
    const after = spansTouching(state, end).filter((span) => inText(span, end) || span.from === end);
    const differ = before.findIndex((span, i) => i >= after.length || (span.from !== after[i].from && !sameKind(state, span, after[i])));
    const shared = differ < 0 ? before.length : differ;
    // Two of a kind that meet are one: the markers between them go, which can
    // bring together two more inside them.
    const [from, to] = before.slice(0, shared).reduce(
      ([low, high], span, i) => (span.from === after[i].from ? [low, high] : [Math.min(low, span.textTo), Math.max(high, after[i].textFrom)]),
      [start, end],
    );
    closing = before.slice(shared).filter((span) => inText(span, start)).reverse();
    opening = after.slice(shared).filter((span) => inText(span, end));
    if (from === start && to === end) break;
    // Split code can have a space that kept its backticks apart (lineBreak.ts).
    const joinsCode = before.slice(0, shared).some((span, i) => span.name === "InlineCode" && span.from !== after[i].from);
    start = joinsCode && /` $/.test(state.sliceDoc(from - 2, from)) ? from - 1 : from;
    end = joinsCode && state.sliceDoc(to, to + 2) === " `" ? to + 1 : to;
  }

  // Bold cannot start or end with a space, so those go outside its markers.
  const inside = text !== "" && !text.includes("\n") && text.trim() === text;
  const head = state.sliceDoc(state.doc.lineAt(start).from, start);
  const tail = state.sliceDoc(end, state.doc.lineAt(end).to);
  const spaceBefore = !inside && closing.some((span) => FLANKING.has(span.name)) ? spacesAtEnd(head) : "";
  const spaceAfter = opening.some((span) => FLANKING.has(span.name)) ? spacesAtStart(tail) : "";
  const close = closing.map((span) => span.part?.close ?? closeMarker(state, span)).join("");
  const open = opening.map((span) => openMarker(state, span)).join("");

  const first = inside ? text + close : close + spaceBefore + text;
  const insert = first + spaceAfter + open;
  // A caret that stood in bold stays in what is left of it.
  const { empty, head: caretWas } = state.selection.main;
  const staysIn = text === "" && spaceAfter === "" && opening.some((span) => inText(span, empty ? caretWas : from));
  const caret = staysIn ? insert.length : inside ? text.length : spaceBefore || text ? first.length : 0;
  return trimmed(state, { from: start - spaceBefore.length, to: end + spaceAfter.length, insert, caret });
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
