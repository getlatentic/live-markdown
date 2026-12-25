/** @browser: words typed on the empty line under a table stay under it. */

import { userEvent } from "@vitest/browser/context";
import { expect, it } from "vitest";

import { marked, mount, unmount } from "../lineKeys/drive";

const TABLE = "| a | b |\n| - | - |\n| c | d |";

it.each([
  ["two words", `${TABLE}\n‸`, "Z two", `${TABLE}\n\nZ two‸`],
  ["in front of a paragraph", `${TABLE}\n‸\npara`, "Z", `${TABLE}\n\nZ‸\npara`],
  ["a new line of them", `${TABLE}\n‸`, "Z{Enter}two", `${TABLE}\n\nZ\ntwo‸`],
  ["taken back", `${TABLE}\n‸`, "Z{Backspace}y", `${TABLE}\n\ny‸`],
  ["an item", `${TABLE}\n‸`, "- Z", `${TABLE}\n\n- Z‸`],
  ["in an empty item", `${TABLE}\n- ‸`, "Z", `${TABLE}\n- Z‸`],
])("%s", async (_name, before, keys, expected) => {
  const view = mount(before);
  try {
    view.focus();
    await userEvent.keyboard(keys);
    for (let waited = 0; marked(view) !== expected && waited < 500; waited += 10) await new Promise((resume) => setTimeout(resume, 10));
    expect(marked(view)).toBe(expected);
    expect(view.dom.querySelectorAll("tr")).toHaveLength(2);
  } finally {
    unmount(view);
  }
});
