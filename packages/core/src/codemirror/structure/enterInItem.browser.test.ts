/** @browser: Enter in an item, pressed for real, makes the lines that
 *  `model/BlockPrefix.lean` proves are read back in the containers they stood
 *  in, and what is typed next goes in front of the new item's text. */

import { userEvent } from "@vitest/browser/context";
import { expect, it } from "vitest";

import enters from "../../../model/block-enter.tsv?raw";
import { mount, unmount } from "../lineKeys/drive";

it("splits the item as the proved definition does", async () => {
  const rows = enters.trimEnd().split("\n");
  const wrong: string[] = [];
  for (const row of rows) {
    const [before, after] = row.split("\t").map((cell) => cell.split("\\n").join("\n"));
    const expected = after.replace("y", "Zy");
    const view = mount(before);
    view.focus();
    await userEvent.keyboard("{Enter}Z");
    for (let waited = 0; view.state.doc.toString() !== expected && waited < 300; waited += 10) await new Promise((resume) => setTimeout(resume, 10));
    const made = view.state.doc.toString();
    if (made !== expected) wrong.push(`${JSON.stringify(before)} -> ${JSON.stringify(made)}, not ${JSON.stringify(expected)}`);
    unmount(view);
  }
  expect(wrong.join("\n")).toBe("");
  expect(rows.length).toBeGreaterThan(200);
}, 120_000);
