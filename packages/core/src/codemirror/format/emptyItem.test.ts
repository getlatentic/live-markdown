// @vitest-environment jsdom
/** The format buttons on a line that has a marker and no text yet. */

import type { Command } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";

import { marked, mount, type, unmount } from "../lineKeys/drive";
import { blockCommands } from "./blockCommands";
import { formatCommands } from "./formatCommands";

let view: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (view) unmount(view);
  view = null;
});

function running(before: string, ...commands: Command[]): string {
  view = mount(before);
  for (const command of commands) command(view);
  return marked(view);
}

const { toggleBold, toggleItalic, toggleInlineCode } = formatCommands;
const { toggleCodeBlock } = blockCommands;

describe("a format toggle with the caret in front of a line's marker", () => {
  it.each([
    ["a\n\n‸- ", toggleBold, "a\n\n- **x‸**"],
    ["a\n\n‸- ", toggleItalic, "a\n\n- *x‸*"],
    ["a\n\n‸- ", toggleInlineCode, "a\n\n- `x‸`"],
    ["a\n\n‸1. ", toggleBold, "a\n\n1. **x‸**"],
    ["a\n\n‸- [ ] ", toggleBold, "a\n\n- [ ] **x‸**"],
    ["a\n\n‸> ", toggleBold, "a\n\n> **x‸**"],
    ["a\n\n‸# ", toggleBold, "a\n\n# **x‸**"],
    ["a\n\n‸- item", toggleBold, "a\n\n- **x‸**item"],
  ])("%j writes behind it", (before, command, after) => {
    expect(running(before, command, (typed) => (type(typed, "x"), true))).toBe(after);
  });

  it("pressed twice leaves the line as it was", () => {
    expect(running("a\n\n‸- ", toggleBold, toggleBold)).toBe("a\n\n- ‸");
  });
});

describe("the code block button, pressed twice", () => {
  it.each(["- a\n- ‸", "- a\n- ‸b", "a\n\n# ‸Head", "a\n\n> ‸quoted", "- [ ] ‸", "1. ‸", "‸plain", "- a\n  - ‸b"])("leaves the caret of %j at the text", (before) => {
    expect(running(before, toggleCodeBlock, toggleCodeBlock)).toBe(before);
  });

  it("and then bold is bold in the item", () => {
    expect(running("- a\n- ‸", toggleCodeBlock, toggleCodeBlock, toggleBold, (typed) => (type(typed, "x"), true))).toBe("- a\n- **x‸**");
  });
});
