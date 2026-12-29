// @vitest-environment jsdom
/** Blocks put in beside others: each stays whole. */
import type { EditorView } from "@codemirror/view";
import { afterEach, expect, it } from "vitest";

import { mathExtension } from "../extensions";
import { marked, mount, unmount } from "../lineKeys/drive";
import { blockCommands } from "./blockCommands";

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
] as const)("%s in %j", (name, before, after) => {
  view = mount(before, [mathExtension]);
  expect(blockCommands[name](view)).toBe(true);
  expect(marked(view)).toBe(after);
});
