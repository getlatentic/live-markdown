// @vitest-environment jsdom
/** The buttons that change an item's marker, on items that have more in them
 *  than their text: what is in the item stays with it. */

import { expect, it } from "vitest";

import { ACTIONS } from "./actions";
import { ITEMS } from "./notes";
import { survey } from "./perNote";

it("keep what is in an item with it", async () => {
  const { findings, performed } = await survey(ACTIONS.filter(({ name, marksItems }) => marksItems || name.startsWith("toggleHeading")), ITEMS);
  expect(performed).toBeGreaterThan(1_000);
  expect(findings.map(({ action, before, after, problem }) => `${action}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}: ${problem}`)).toEqual([]);
});
