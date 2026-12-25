/**
 * Keep typed whitespace from dissolving emphasis (#94).
 *
 * CommonMark's flanking rules make a closing `**`/`*`/`~~` delimiter literal
 * when preceded by whitespace (and an opening one when followed by it). The
 * caret's resting position at a bold word's end is INSIDE the construct —
 * before the hidden closing marker — so typing a space there writes
 * `**Compose **`, the delimiters stop parsing, and the raw markers appear in
 * rich mode.
 *
 * Whitespace typed at a flanking-sensitive construct's content edge belongs
 * OUTSIDE its markers: `**Compose** ` / ` **Compose**`. This filter re-sites
 * such insertions; everything else passes through untouched. Inline code is
 * exempt — code spans have no flanking rule and edge spaces are meaningful.
 */

import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import { spansAround } from "../core/inlineSpan";

// Exported from this module up to 0.8.3, and the module path is part of the
// published surface (api/0.4.7.json).
export { lineBreakSite } from "./lineBreak";

const FLANKING_SENSITIVE = new Set(["StrongEmphasis", "Emphasis", "Strikethrough"]);

/** Where whitespace typed at `pos` must land so no construct's marker is
 *  made text, hopping outward through nested constructs (`***x***` needs two
 *  hops). `pos` itself when it is not at the edge of one's text. */
function siteOutsideFlanking(state: EditorState, pos: number, side: "textFrom" | "textTo"): number {
  for (;;) {
    const span = spansAround(state, pos).find((around) => FLANKING_SENSITIVE.has(around.name) && around[side] === pos);
    if (!span) return pos;
    pos = side === "textTo" ? span.to : span.from;
  }
}

export const flankingGuard = EditorState.transactionFilter.of((tr: Transaction) => {
  if (!tr.docChanged || !tr.isUserEvent("input.type") || tr.isUserEvent("input.type.compose")) {
    return tr;
  }
  // Exactly one pure insertion of whitespace — a keystroke, not a wrap/paste.
  let insertion: { from: number; text: string } | null = null;
  let eligible = true;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    if (insertion || fromA !== toA || !/^\s+$/.test(inserted.toString())) eligible = false;
    else insertion = { from: fromA, text: inserted.toString() };
  });
  if (!eligible || !insertion) return tr;
  const { from, text } = insertion as { from: number; text: string };

  const end = siteOutsideFlanking(tr.startState, from, "textTo");
  const resited = end !== from ? end : siteOutsideFlanking(tr.startState, from, "textFrom");
  if (resited === from) return tr;

  return {
    changes: { from: resited, insert: text },
    selection: EditorSelection.cursor(resited + text.length),
    userEvent: "input.type",
    scrollIntoView: true,
  };
});
