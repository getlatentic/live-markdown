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
  // Backspace and a click below the table rest the caret at its end. The
  // browser then puts a letter on the line below.
  ["at the table's end", `${TABLE}‸\n\npara`, "Zw", `${TABLE}\n\nZw‸\n\npara`],
  ["at the end of a table with nothing below", `${TABLE}‸`, "Zw", `${TABLE}\n\nZw‸`],
  ["in front of a table with nothing else", `‸${TABLE}`, "Zw", `Zw‸\n${TABLE}`],
  ["at the end of a table right above text", `${TABLE}‸\n# para`, "Zw", `${TABLE}\n\nZw‸\n# para`],
  ["at the end of a table in a quote", "> | a | b |\n> | - | - |\n> | c | d |‸\n>\n> para", "Zw", "> | a | b |\n> | - | - |\n> | c | d |\n>\n> Zw‸\n>\n> para"],
  ["at the end of a table, taken back", `${TABLE}‸\n\npara`, "Z{Backspace}y", `${TABLE}\n\ny‸\n\npara`],
  ["in front of a table", `para\n\n‸${TABLE}`, "Zw", `para\n\nZw‸\n${TABLE}`],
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
