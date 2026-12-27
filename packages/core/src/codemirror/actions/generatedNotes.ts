/**
 * The laws (`laws.ts`) on notes nobody picked: every way to put up to three
 * blocks in and under each other, and a share of the notes of four
 * (`nested.ts`). The notes of four are too many to perform every action
 * everywhere, so each has a share of its cases, and which ones goes round.
 * In four parts, for test files that run beside each other.
 */

import { describe, expect, it } from "vitest";

import { pauses } from "../lineKeys/pause";
import { ACTIONS } from "./actions";
import { nestedNotes } from "./nested";
import { type Finding, survey } from "./perNote";

export const PARTS = 4;

/** Three bullets on one line are a line across the page once their text goes:
 *  Markdown has no other reading for `- - -`. */
const isRuleWhenEmptied = (note: string): boolean => /^(?:- ){3}/m.test(note);

/** Of so many notes of a size, one, and of so many cases on it, one. */
interface Share {
  size: number;
  notes: number;
  cases: number;
}

const SHARES: readonly Share[] = [
  { size: 1, notes: 1, cases: 1 },
  { size: 2, notes: 1, cases: 1 },
  { size: 3, notes: 1, cases: 1 },
  { size: 4, notes: 16, cases: 5 },
];

export function holdsForPart(part: number): void {
  describe(`actions on generated notes, part ${part} of ${PARTS}`, async () => {
    const findings: Finding[] = [];
    let performed = 0;
    const pause = pauses(10_000);
    for (const { size, notes, cases } of SHARES) {
      const own = nestedNotes(size).filter((note) => !isRuleWhenEmptied(note)).filter((_, nth) => nth % notes === 0).filter((_, nth) => nth % PARTS === part - 1);
      for (const [nth, note] of own.entries()) {
        await pause();
        const made = await survey(ACTIONS, [note], (at) => at % cases === nth % cases);
        findings.push(...made.findings);
        performed += made.performed;
      }
    }

    it("loses no words, shows no marker, and changes no other line", () => {
      const shown = findings.slice(0, 20).map(({ action, before, after, problem }) => `${action}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}: ${problem}`);
      expect({ count: findings.length, shown }).toEqual({ count: 0, shown: [] });
      expect(performed).toBeGreaterThan(20_000);
    });
  });
}
