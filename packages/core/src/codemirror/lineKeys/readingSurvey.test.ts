// @vitest-environment jsdom
/**
 * Counts, per key, the lines a key changes the reading of across generated
 * documents, where `pnpm test:reading` stops at the first. Run with
 * `pnpm survey:reading`; the counts compare two versions of the keys.
 */

import fc from "fast-check";
import { describe, it } from "vitest";

import { caseArb, check, keyName } from "./readingCases";

const RUNS = Number(import.meta.env.READING_SURVEY_RUNS ?? 0);

describe.skipIf(RUNS === 0)("How many readings the line keys change", () => {
  it(`on ${RUNS} generated documents`, () => {
    const counts = new Map<string, number>();
    for (const { marked, key } of fc.sample(caseArb, { numRuns: RUNS, seed: 7 })) {
      const name = keyName(key);
      counts.set(name, (counts.get(name) ?? 0) + check(marked, key).violations.length);
    }
    const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
    const rows = [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([name, n]) => `${name}\t${n}`);
    console.log(["Changed readings", ...rows, `All\t${total}`].join("\n"));
  });
});
