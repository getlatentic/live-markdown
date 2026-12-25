/** `replaced` is the edit that `model/InlineEdit.lean` proves right for text
 *  of any length: `model/inline-edit.tsv` is what that definition answers. */

import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

import { replaced } from "./model";

const LINK = { name: "Link", open: "[", close: "](u)" };
const rows = readFileSync(new URL("../../../model/inline-edit.tsv", import.meta.url), "utf8").trim().split("\n");

it("edits a cover as the proved definition does", () => {
  const wrong = rows.filter((row) => {
    const [a, b, n, start, stop] = row.split("\t").map(Number);
    const { covers } = replaced({ text: "wxyz", covers: [{ style: LINK, from: start, to: stop }], atoms: [] }, a, b, "Q".repeat(n));
    return row !== [a, b, n, start, stop, covers[0]?.from ?? "gone", covers[0]?.to ?? "gone"].join("\t");
  });
  expect(rows.length).toBeGreaterThan(400);
  expect(wrong).toEqual([]);
});
