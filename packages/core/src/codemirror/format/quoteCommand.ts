/**
 * The quote button. Each line gains a quote or sheds the one around it by
 * itself, but the lines in an item go with the line of its marker. An empty
 * line of a quote is a line of it like the others.
 */

import type { Replacement } from "../structure/print";
import { itemInQuote, linesQuoted, linesUnquoted, textUnquoted } from "../structure/quoteItem";
import { itemsEnd } from "../structure/window";
import { lineCommand, markerPut } from "./lineCommand";

export const toggleBlockquote = lineCommand("input.format.blockquote", (state, lines) => {
  const changes: Replacement[] = [];
  let done = 0;
  for (const entry of lines) {
    const { line: { number }, info } = entry;
    if (number <= done) continue;
    const isFirst = done !== number - 1;
    const start = info.list ? number : info.quote && itemInQuote(state, number);
    done = start === null ? number : itemsEnd(state, { first: start, last: start });
    if (!info.quote) changes.push(markerPut(state, entry, "> "), ...(info.list ? linesQuoted(state, number) : []));
    else changes.push(...(start === null ? textUnquoted(state, number, isFirst) : linesUnquoted(state, start)));
  }
  return changes;
}, { empty: /^\s*$/ });
