// @vitest-environment jsdom
/** The heading and task buttons on an item whose text is a quote or a
 *  heading. Hashes and boxes are markers only right before text, so they go
 *  behind the quote mark. */

import type { Command } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { marked, mount, unmount } from "../lineKeys/drive";
import { blockCommands } from "./blockCommands";

const { toggleHeading1, toggleHeading2, toggleTaskList } = blockCommands;

function running(before: string, ...commands: Command[]): string {
  const view = mount(before);
  try {
    for (const command of commands) command(view);
    return marked(view);
  } finally {
    unmount(view);
  }
}

describe("on a quote or a heading in an item", () => {
  it.each<[string, Command[], string]>([
    ["- > it‸em", [toggleHeading1], "- > # it‸em"],
    ["- > # it‸em", [toggleHeading2], "- > ## it‸em"],
    ["- > it‸em", [toggleHeading1, toggleHeading1], "- > it‸em"],
    ["1. > > it‸em", [toggleHeading1], "1. > > # it‸em"],
    ["- # He‸ad", [toggleTaskList], "- [ ] He‸ad"],
    ["- > it‸em", [toggleTaskList], "- > - [ ] it‸em"],
    ["- > # it‸em", [toggleTaskList], "- > - [ ] it‸em"],
    ["- > it‸em", [toggleTaskList, toggleTaskList], "- > it‸em"],
  ])("%s %#", (before, commands, after) => {
    expect(running(before, ...commands)).toBe(after);
  });
});
