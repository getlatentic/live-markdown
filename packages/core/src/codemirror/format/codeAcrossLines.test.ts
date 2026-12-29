// @vitest-environment jsdom
/** Code in the text that goes on past a line's end, when a button makes a block
 *  of one of its lines. */
import type { EditorView } from "@codemirror/view";
import { afterEach, expect, it } from "vitest";

import { marked, mount, unmount } from "../lineKeys/drive";
import { blockCommands } from "./blockCommands";

let view: EditorView | null = null;
afterEach(() => {
  if (view) unmount(view);
  view = null;
});

it.each([
  ["toggleHeading1", "a ```\n| ‸b\nc``` d", "a \n# ```| ‸b```\n```c``` d"],
  ["toggleHeading1", "a ```b‸\nc``` d", "# a ```b‸```\n```c``` d"],
  ["toggleHeading1", "a ```b‸\nc\ne``` d", "# a ```b‸```\n`c\ne` d"],
  ["toggleHeading1", "a [‸\nb](u) d", "# a \n[‸b](u) d"],
  ["toggleBulletList", "a ```\n‸b\nc``` d", "a \n- ```‸b```\n```c``` d"],
  ["toggleHeading1", "a ```\n‸b\nc `x` e``` d", "a \n# ```‸b```\n```c `x` e``` d"],
  ["toggleHeading1", "> Run `‸\n> npm i` now", "> # Run \n> `‸npm i` now"],
  ["toggleHeading1", "> see [‸\n> docs](u) now", "> # see \n> [‸docs](u) now"],
  ["toggleHeading1", "> Run `npm‸\n> i` now", "> # Run `npm‸`\n> `i` now"],
  ["toggleBulletList", "> > a **b‸\n> > c** d", "> > - a **b‸**\n> > **c** d"],
] as const)("%s in %j", (name, before, after) => {
  view = mount(before);
  blockCommands[name](view);
  expect(marked(view)).toBe(after);
});
