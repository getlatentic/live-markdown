// @vitest-environment jsdom
/**
 * Every line key, on generated documents, leaves the lines it does not act
 * on reading as they did. Run with `pnpm test:reading`.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { caseArb, check, keyName } from "./readingCases";

const RUNS = Number(import.meta.env.KEYS_READING_RUNS ?? 0);

describe.skipIf(RUNS === 0)("A line key keeps how the rest of the document reads", () => {
  it(`on ${RUNS} generated documents`, () => {
    fc.assert(
      fc.property(caseArb, ({ marked: doc, key }) => {
        const { after, violations } = check(doc, key);
        expect(violations, `${keyName(key)} on ${JSON.stringify(doc)} gave ${JSON.stringify(after)}`).toEqual([]);
      }),
      { numRuns: RUNS, seed: Number(import.meta.env.KEYS_READING_SEED ?? 42) },
    );
  });
});
