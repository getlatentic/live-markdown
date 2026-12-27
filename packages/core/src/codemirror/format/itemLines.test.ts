// @vitest-environment jsdom
/** A button that changes an item's marker, or takes it off: the lines in the
 *  item start under its text, so they move with it. */

import { history, undo } from "@codemirror/commands";
import type { Command, EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { marked, mount, unmount } from "../lineKeys/drive";
import { blockCommands } from "./blockCommands";

const { toggleBulletList, toggleOrderedList, toggleTaskList, toggleHeading1 } = blockCommands;

function after(before: string, act: (view: EditorView) => void): string {
  const view = mount(before, [{ name: "history", version: "1.0.0", extensions: [history()] }]);
  try {
    act(view);
    return marked(view);
  } finally {
    unmount(view);
  }
}

describe("numbers for a bullet", () => {
  it.each([
    ["an item under it", "- ‸a\n  - b\n- c", "1. ‸a\n   - b\n- c"],
    ["items two deep", "- ‸a\n  - b\n    - c", "1. ‸a\n   - b\n     - c"],
    ["text that starts with a number", "- ‸a\n  2. b", "1. ‸a\n   2. b"],
    ["more of its text", "- ‸a\n  b", "1. ‸a\n   b"],
    ["text without the indent", "- ‸a\nb", "1. ‸a\nb"],
    ["a paragraph and code", "- ‸a\n\n  p\n\n      code", "1. ‸a\n\n   p\n\n       code"],
    ["a fence", "- ‸a\n  ```\n    x\n\n  ```", "1. ‸a\n   ```\n     x\n\n   ```"],
    ["a quote", "- ‸a\n  > q\n  > r", "1. ‸a\n   > q\n   > r"],
    ["in a quote", "> - ‸a\n>   - b", "> 1. ‸a\n>    - b"],
    ["a tab", "- ‸a\n\t- b", "1. ‸a\n     - b"],
    ["more spaces after the marker", "-   ‸a\n    - b", "1.   ‸a\n     - b"],
    ["selected with it", "- «a\n  - b\n    c»\n    d", "1. «a\n   1. b\n      1. c»\n      d"],
  ])("%s", (_name, before, expected) => {
    expect(after(before, toggleOrderedList)).toBe(expected);
  });
});

describe("a bullet for a number", () => {
  it.each([
    ["an item under it", "1. ‸a\n   - b", "- ‸a\n  - b"],
    ["a long number", "10. ‸a\n    - b\n      - c", "- ‸a\n  - b\n    - c"],
    ["code", "1. ‸a\n\n       code", "- ‸a\n\n      code"],
    ["items on one line", "- 1. ‸a\n     b", "- - ‸a\n    b"],
  ])("%s", (_name, before, expected) => {
    expect(after(before, toggleBulletList)).toBe(expected);
  });
});

describe("no marker", () => {
  it.each<[string, string, string, Command?]>([
    ["an item under it", "- ‸a\n  - b\n    - c", "‸a\n- b\n  - c"],
    ["code", "- ‸a\n\n      code", "‸a\n\n    code"],
    ["an item in an item", "- p\n  - ‸a\n    - b", "- p\n  ‸a\n  - b"],
    ["selected with it", "- «a\n  - b»\n    - c", "«a\nb»\n- c"],
    // The text goes on with that of the item above, and what is in it too.
    ["under another item", "- z\n- ‸a\n  - b\n\n      code", "- z\n‸a\n  - b\n\n      code"],
    ["code under another item", "- z\n- ‸a\n\n      code", "- z\n‸a\n\n      code"],
    ["under an item with a longer number", "9. y\n10. z\n11. ‸a\n    - b", "9. y\n10. z\n‸a\n    - b", toggleOrderedList],
    ["under a deeper item", "- z\n  - y\n- ‸a\n\n  p", "- z\n  - y\n‸a\n\n  p"],
    ["an item with no text", "- ‸a\n  - \n  - b", "‸a\n\n- \n- b"],
  ])("%s", (_name, before, expected, button = toggleBulletList) => {
    expect(after(before, button)).toBe(expected);
  });

  it("takes the indent of a long number off", () => {
    expect(after("10. ‸a\n    - b", toggleOrderedList)).toBe("‸a\n- b");
  });

  it("goes for a heading", () => {
    expect(after("1. ‸a\n   - b", toggleHeading1)).toBe("# ‸a\n- b");
  });

  it.each([
    ["- ‸a\n  2. b", "# ‸a\n2\\. b"],
    ["- ‸a\n  10) b", "# ‸a\n10\\) b"],
    ["1. ‸a\n   2. b", "# ‸a\n2\\. b"],
    ["- ‸a\n      b", "# ‸a\nb"],
  ])("leaves the text under a heading text: %j", (before, expected) => {
    expect(after(before, toggleHeading1)).toBe(expected);
  });
});

it.each([
  [toggleBulletList, "‸a\n\n```\n\tgcc\n```"],
  [toggleOrderedList, "1. ‸a\n\n   ```\n   \tgcc\n   ```"],
  [toggleHeading1, "# ‸a\n\n```\n\tgcc\n```"],
])("the tabs in a fence stay: %o", (command, expected) => {
  expect(after("- ‸a\n\n  ```\n  \tgcc\n  ```", command)).toBe(expected);
});

it.each([
  ["- a\n      ‸b", toggleHeading1, "- a\n  # ‸b"],
  ["- a\n\t\t‸b", toggleOrderedList, "- a\n  1. ‸b"],
])("a marker on text indented further than one may be: %j", (before, command, expected) => {
  expect(after(before, command)).toBe(expected);
});

it("an empty line of code keeps its spaces", () => {
  expect(after("- ‸a\n\n  ```\n  x\n        \n  y\n  ```", toggleOrderedList)).toBe("1. ‸a\n\n   ```\n   x\n         \n   y\n   ```");
});

it("a task's box is part of its text", () => {
  expect(after("- ‸a\n  - b", toggleTaskList)).toBe("- [ ] ‸a\n  - b");
  expect(after("1. ‸a\n   - b", toggleTaskList)).toBe("- [ ] ‸a\n  - b");
  expect(after("- [ ] ‸a\n  - b", toggleOrderedList)).toBe("1. ‸a\n   - b");
});

it.each(["- ‸a\n  - b\n\n    c", "1. ‸a\n   - b", "- ‸a\n\t- b"])("one undo restores %j", (before) => {
  expect(
    after(before, (view) => {
      toggleOrderedList(view);
      undo(view);
    }),
  ).toBe(before);
});
