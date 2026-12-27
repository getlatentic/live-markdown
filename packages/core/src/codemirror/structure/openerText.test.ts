// @vitest-environment jsdom
/** Text put on the line that opens a code block. */

import { history, undo } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { afterEach, expect, it } from "vitest";

import { marked, mount, paste, type, unmount } from "../lineKeys/drive";

let view: EditorView | null = null;
afterEach(() => {
  if (view) unmount(view);
  view = null;
});

it.each([
  ["one line in front of the fence", "‸```\ncode", "X", "```\nX‸code"],
  ["lines behind the fence", "```‸\n\n```", "X\nY", "```\nX\nY‸\n```"],
  ["lines behind the fence of a block without a line", "```‸", "X\nY", "```\nX\nY‸"],
  ["a language behind the fence", "```‸\n\n```", "js", "```js‸\n\n```"],
  ["a line in an item's code", "- a\n- ‸```\n  b", "X", "- a\n- ```\n  X‸b"],
])("pastes %s", (_what, before, text, after) => {
  view = mount(before);
  paste(view, { text });
  expect(marked(view)).toBe(after);
});

it("types in front of an open block into its code", () => {
  view = mount("‸```\ncode");
  type(view, "ab");
  expect(marked(view)).toBe("```\nab‸code");
});

it("gives the note back when a paste on the fence is undone", () => {
  view = mount("‸```\ncode", [{ name: "history", version: "1.0.0", extensions: [history()] }]);
  paste(view, { text: "X" });
  undo(view);
  expect(marked(view).replace("‸", "")).toBe("```\ncode");
});
