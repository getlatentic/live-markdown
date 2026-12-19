// @vitest-environment jsdom
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { lineArb } from "../lineKeys/readingCases";
import { read as reference } from "../lineKeys/reading";
import { mount, unmount } from "../lineKeys/drive";
import type { ModelLine } from "./model";
import { printLine, printRegion } from "./print";
import { readSpan } from "./read";

const docArb = fc.array(lineArb, { minLength: 1, maxLength: 8 }).map((lines) => lines.join("\n"));

/** Every run of whole lines of `doc`, read as a region. */
function regions(doc: string) {
  const view = mount(`‸${doc}`);
  const { state } = view;
  unmount(view);
  const found = [];
  for (let first = 1; first <= state.doc.lines; first++) {
    for (let last = first; last <= state.doc.lines; last++) found.push({ state, region: readSpan(state, first, last) });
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

  it("reads a line the same in every window around it", () => {
    const seen = (line: ModelLine) => `${line.containers.length}|${[...line.marks].map((item) => `${item.indent}${item.marker}${item.padding}`).join(",")}|${line.written}|${line.text}|${line.leaf}|${line.continuesParagraph}`;
    fc.assert(
      fc.property(docArb, (doc) => {
        const whole = new Map<number, string>();
        for (const { region } of regions(doc)) {
          region.lines.forEach((line, i) => {
            const number = region.firstLine + i;
            const reading = seen(line);
            if (!whole.has(number)) whole.set(number, reading);
            expect(reading, `line ${number} of ${JSON.stringify(doc)} from ${region.firstLine}`).toBe(whole.get(number));
          });
        }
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
