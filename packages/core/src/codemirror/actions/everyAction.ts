/**
 * Every action at every place of every small note keeps the laws (`laws.ts`).
 * In four parts, for test files that run beside each other.
 */

import { describe, expect, it } from "vitest";

import { ACTIONS } from "./actions";
import { NOTES } from "./notes";
import { survey } from "./perNote";

export const PARTS = 4;

export function holdsForPart(part: number): void {
  describe(`every action on every small note, part ${part} of ${PARTS}`, async () => {
    const { findings, performed, changed, events } = await survey(ACTIONS, NOTES.filter((_, nth) => nth % PARTS === part - 1));

    it("loses no words, shows no marker, and changes no other line", () => {
      const shown = findings.slice(0, 20).map(({ action, before, after, problem }) => `${action}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}: ${problem}`);
      expect({ count: findings.length, shown }).toEqual({ count: 0, shown: [] });
    });

    it("makes most of the edits it asks for, each under a name its action gives", () => {
      expect(performed).toBeGreaterThan(25_000);
      expect(changed).toBeGreaterThan(performed / 2);
      const unnamed = ACTIONS.filter((action) => !action.isInCode).flatMap(({ name, events: own }) => {
        const made = [...(events.get(name) ?? [])];
        if (made.length === 0 && own.length > 0) return [`${name} changed nothing`];
        return made.filter((event) => !own.some((given) => event === given || event.startsWith(`${given}.`))).map((event) => `${name} made ${event}`);
      });
      expect(unnamed).toEqual([]);
    });
  });
}
