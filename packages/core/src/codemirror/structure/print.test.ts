// @vitest-environment jsdom
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { lineArb } from "../lineKeys/readingCases";
import { read as reference } from "../lineKeys/reading";
import { mount, unmount } from "../lineKeys/drive";
import { printLine, printRegion } from "./print";
import { readRegion } from "./read";

const docArb = fc.array(lineArb, { minLength: 1, maxLength: 8 }).map((lines) => lines.join("\n"));

/** The regions of `doc`, one per top-level quote or list. */
function regions(doc: string) {
  const view = mount(`‸${doc}`);
  const { state } = view;
  unmount(view);
  const found = [];
  for (let n = 1; n <= state.doc.lines; n++) {
    const region = readRegion(state, n);
    if (region && region.firstLine === n) found.push({ state, region });
  }
  return found;
}

/** How the reference reads each line: its quotes and items, and its kind. */
const shape = (doc: string) => reference(doc).lines.map((line) => `${line.path.map((part) => (part === ">" ? ">" : "i")).join("")}:${line.leaf}`);

describe("The structure model", () => {
  it("prints a region it read, unchanged, as it was", () => {
    fc.assert(
      fc.property(docArb, (doc) => {
        for (const { state, region } of regions(doc)) expect(printRegion(state, region).changes).toEqual([]);
      }),
      { numRuns: 500, seed: 1 },
    );
  });

  it("writes every line from its containers and reads the same", () => {
    fc.assert(
      fc.property(docArb, (doc) => {
        for (const { state, region } of regions(doc)) {
          const fresh = region.lines.map((line) => printLine({ ...line, source: null }));
          const lines = state.doc.toString().split("\n");
          lines.splice(region.firstLine - 1, region.count, ...fresh);
          const printed = lines.join("\n");
          expect(shape(printed), `${JSON.stringify(doc)} printed ${JSON.stringify(printed)}`).toEqual(shape(state.doc.toString()));
        }
      }),
      { numRuns: 500, seed: 1 },
    );
  });
});
