/** Text typed in the styles that are turned on, whatever the text around it has. */

import type { EditorState } from "@codemirror/state";

import { inText } from "../core/inlineSpan";
import { blockAround, readsAt } from "./block";
import { checked } from "./checked";
import { placesIn, type Replacement, trimmed } from "./edit";
import type { Inline, Style } from "./model";
import { read } from "./read";
import { withoutStyle, withStyle } from "./style";

export interface Typed {
  /** Its caret stands behind the text. */
  change: Replacement;
  /** Where text starts that has yet to get its styles: bold cannot end in a
   *  space, so a space stands outside until a letter follows. */
  gap: number | null;
}

/** `text` typed at `from`, or what stands from `from` to `to` where `text` is
 *  null, with the styles `on` and without those `off`. What was typed since
 *  `gap` gets the styles `on` too. Null where no markdown says it. */
export function typedIn(state: EditorState, { from, to, text, gap }: { from: number; to: number; text: string | null; gap: number | null }, on: readonly Style[], off: readonly Style[]): Typed | null {
  const block = blockAround(state, from);
  const { inline, spans, offsetOf } = read(state, block.from, block.to);
  const start = offsetOf(from);
  const end = text === null ? offsetOf(to) : start + text.length;
  const typed = text === null ? inline : inserted(inline, start, text, (i) => inText(spans[i], from));
  const since = gap === null ? start : Math.min(start, offsetOf(gap));
  const without = off.reduce((styled, { name }) => withoutStyle(styled, start, end, name), typed);
  const wanted = on.reduce((styled, style) => withStyle(styled, since, end, style), without);
  const written = checked(wanted, readsAt(state, block));
  if (!written) return null;
  const places = placesIn(wanted, written.inline);
  const last = places[end - 1];
  const has = ({ name }: Style) => written.inline.covers.some((cover) => cover.style.name === name && cover.from <= last && last < cover.to);
  return {
    change: trimmed(state, { from: block.from, to: block.to, insert: written.source, caret: written.after(last + 1) }),
    gap: on.every(has) ? null : block.from + written.before(places[since]),
  };
}

/** `inline` with `text` put in at `at`, in the covers for which `takes` is
 *  true where it stands at the end of one. */
function inserted(inline: Inline, at: number, text: string, takes: (cover: number) => boolean): Inline {
  const covers = inline.covers.map((cover, i) => {
    const isIn = cover.from <= at && at <= cover.to && takes(i);
    const style = isIn && cover.style.edited ? cover.style.edited : cover.style;
    return { style, from: cover.from >= at && !isIn ? cover.from + text.length : cover.from, to: cover.to > at || isIn ? cover.to + text.length : cover.to };
  });
  const atoms = inline.atoms.map((atom) => (atom.from >= at ? { from: atom.from + text.length, to: atom.to + text.length } : atom));
  return { text: inline.text.slice(0, at) + text + inline.text.slice(at), covers, atoms };
}
