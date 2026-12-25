// @vitest-environment jsdom
/** Text on the line under a table: with no empty line between, Markdown reads
 *  it as one more row. */

import { describe, expect, it } from "vitest";

import { treeAt } from "../core/treeAt";
import { marked, mount, paste, type, unmount } from "../lineKeys/drive";

const TABLE = "| a | b |\n| - | - |\n| c | d |";

describe("text put on the empty line under a table", () => {
  it.each([
    ["at the end of the note", `${TABLE}\n‸`, `${TABLE}\n\nz‸`],
    ["in front of a paragraph", `${TABLE}\n‸\n\npara`, `${TABLE}\n\nz‸\n\npara`],
    ["in a quote", "> | a | b |\n> | - | - |\n> ‸", "> | a | b |\n> | - | - |\n> \n> z‸"],
  ])("leaves an empty line between: %s", (_name, before, expected) => {
    for (const put of [(view: Parameters<typeof type>[0]) => type(view, "z"), (view: Parameters<typeof type>[0]) => paste(view, { text: "z" })]) {
      const view = mount(before);
      put(view);
      expect(marked(view)).toBe(expected);
      const { head } = view.state.selection.main;
      expect(treeAt(view.state, head).resolveInner(head, -1).name).toBe("Paragraph");
      unmount(view);
    }
  });

  it("adds none where there is one, for a row, or on a line with its own marker", () => {
    for (const [before, text, expected] of [
      [`${TABLE}\n\n‸`, "z", `${TABLE}\n\nz‸`],
      [`${TABLE}\n‸`, "|", `${TABLE}\n|‸`],
      ...["- ", "## ", "1. ", "- [ ] ", "> ", "> - "].map((marker) => [`${TABLE}\n${marker}‸`, "z", `${TABLE}\n${marker}z‸`]),
    ]) {
      const view = mount(before);
      type(view, text);
      expect(marked(view)).toBe(expected);
      unmount(view);
    }
  });
});
