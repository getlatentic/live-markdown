// @vitest-environment jsdom
/** Blocks put in beside others: each stays whole. */
import type { EditorView } from "@codemirror/view";
import { afterEach, expect, it } from "vitest";

import { mathExtension } from "../extensions";
import { marked, mount, unmount } from "../lineKeys/drive";
import { blockCommands } from "./blockCommands";
import { isProse } from "./putBlock";

let view: EditorView | null = null;
afterEach(() => {
  if (view) unmount(view);
  view = null;
});

const FORMULA = "$$\na\n$$";
const TABLE = "| «Header» | Header |\n| --- | --- |\n| Cell | Cell |";

it.each([
  ["insertTable", `‸${FORMULA}`, `${FORMULA}\n\n${TABLE}`],
  ["insertDivider", `‸${FORMULA}`, `${FORMULA}\n\n---‸`],
  ["insertDivider", "a‸\nb", "a\n\n---‸\n\nb"],
  ["insertDivider", "a\n‸", "a\n\n---‸"],
  ["insertDivider", "- a‸", "- a\n\n---‸"],
  ["insertDiagram", "a\n\n‸", "a\n\n```mermaid\nflowchart TD\n  «Start» --> End\n```"],
  ["insertDiagram", "```\na‸\n```", "```\na\n```\n\n```mermaid\nflowchart TD\n  «Start» --> End\n```"],
  ["insertDivider", "<!--\nse‸cret\n-->\n\nb", "<!--\nsecret\n-->\n\n---‸\n\nb"],
  ["insertDivider", "<div>\nx‸\n</div>", "<div>\nx\n</div>\n\n---‸"],
  ["insertCodeBlock", "a‸", "a\n\n```\n‸\n```"],
  ["insertCodeBlock", "```js\na‸\n```", "```js\na\n```\n\n```\n‸\n```"],
] as const)("%s in %j", (name, before, after) => {
  view = mount(before, [mathExtension]);
  expect(blockCommands[name](view)).toBe(true);
  expect(marked(view)).toBe(after);
});

it.each(["```\na‸", "<!-- a\n\nb‸", "<!--\n‸", "<pre>\na\n\nb‸", "<?php\n‸"])("nothing goes in %j, which has no end", (note) => {
  view = mount(note);
  expect(blockCommands.insertDivider(view)).toBe(false);
  expect(marked(view)).toBe(note);
});

it.each([
  ["‸/", true],
  ["a\n\n- ‸/", true],
  ["a\n\n    ‸/", false],
  ["```\n‸/\n```", false],
  ["<!--\n‸/\n-->", false],
  ["<div>\n‸/\n</div>", false],
  ["$$\n‸/\n$$", false],
  ["`a\n‸/\nb`", false],
])("%j is prose: %s", (note, expected) => {
  view = mount(note, [mathExtension]);
  expect(isProse(view.state, note.indexOf("‸"))).toBe(expected);
});
