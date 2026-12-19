import fc from "fast-check";
import { ChangeSet } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { mapSorted } from "./mapSorted";

const LENGTH = 30;

/** Changes in order over a document of LENGTH: deletions, insertions and replacements. */
const changesArb = fc
  .array(fc.record({ at: fc.nat(LENGTH), cut: fc.nat(4), insert: fc.string({ maxLength: 3 }) }), { maxLength: 6 })
  .map((specs) => {
    const sorted = specs.sort((a, b) => a.at - b.at);
    const spec: { from: number; to: number; insert: string }[] = [];
    let end = 0;
    for (const { at, cut, insert } of sorted) {
      const from = Math.max(at, end);
      const to = Math.min(from + cut, LENGTH);
      if (from > LENGTH) break;
      spec.push({ from, to, insert });
      end = to + 1;
    }
    return ChangeSet.of(spec, LENGTH);
  });

describe("Mapping positions in order in one pass", () => {
  it("maps each as mapPos does", () => {
    fc.assert(
      fc.property(changesArb, fc.constantFrom(-1 as const, 1 as const), (changes, assoc) => {
        const positions = Array.from({ length: LENGTH + 1 }, (_, i) => i);
        expect(mapSorted(changes, positions, assoc)).toEqual(positions.map((pos) => changes.mapPos(pos, assoc)));
      }),
      { numRuns: 2000, seed: 1 },
    );
  });
});
