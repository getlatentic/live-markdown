/**
 * The quote button. Each line gains a quote or sheds its outermost one by
 * itself, but the lines in an item go with the line of its marker.
 */

import type { Replacement } from "../structure/print";
import { linesQuoted, linesUnquoted } from "../structure/quoteItem";
import { itemsEnd } from "../structure/window";
import { lineCommand, markerPut } from "./lineCommand";

export const toggleBlockquote = lineCommand("input.format.blockquote", (state, lines) => {
  const changes: Replacement[] = [];
  let done = 0;
  for (const entry of lines) {
    const { line: { number }, info } = entry;
    if (number <= done) continue;
    if (info.list) done = itemsEnd(state, { first: number, last: number });
    if (info.quote) changes.push(...(info.list ? linesUnquoted(state, number) : [{ from: info.quote.markFrom, to: info.quote.markTo, insert: "" }]));
    else changes.push(markerPut(state, entry, "> "), ...(info.list ? linesQuoted(state, number) : []));
  }
  return changes;
});
