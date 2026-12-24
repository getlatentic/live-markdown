/**
 * @browser: a note is opened with the caret at its very start, in front of a
 * hidden marker, and the first keys are pressed there.
 */

import { userEvent } from "@vitest/browser/context";
import { describe, expect, it } from "vitest";

import { mount, unmount } from "../lineKeys/drive";
import { blockCommands } from "../format/blockCommands";

const settled = () => new Promise((resolve) => setTimeout(resolve, 100));

async function after(before: string, keys: string[]): Promise<string> {
  const view = mount(before);
  try {
    view.focus();
    for (const key of keys) {
      await userEvent.keyboard(key);
      await settled();
    }
    return view.state.doc.toString();
  } finally {
    unmount(view);
  }
}

describe("the first keys in a note that starts with markers", () => {
  it.each([
    ["‸> # Head", "> # HZead", "> # ead"],
    ["‸- # Head", "- # HZead", "- # ead"],
    ["‸- > quoted", "- > qZuoted", "- > uoted"],
    ["‸> > quoted", "> > qZuoted", "> > uoted"],
  ])("Right and Delete in %j act on its text", async (before, typed, deleted) => {
    expect(await after(before, ["{ArrowRight}", "Z"])).toBe(typed);
    expect(await after(before, ["{Delete}"])).toBe(deleted);
  });
});

describe("keys that reach a line's markers", () => {
  it.each([
    [">> **b‸**", "p\n>> **b‸**", ["{ArrowLeft}", "{ArrowLeft}", "Z"], "pZ\n>> **b**"],
    ["> >> **b‸**", "p\n> >> **b‸**", ["{ArrowLeft}", "{ArrowLeft}", "Z"], "pZ\n> >> **b**"],
    ["an empty heading with text below", "- > #‸\nq", ["{Delete}", "Z"], "- > # Zq"],
    ["closing hashes", "## a # ‸", ["{Backspace}"], "## a #"],
  ])("%s keeps them whole", async (_name, before, keys, expected) => {
    expect(await after(before, keys)).toBe(expected);
  });
});

it("fenced code indented by tabs and spaces keeps its text", async () => {
  const view = mount("- p\n\n\t\ta‸\n      bcd");
  try {
    view.focus();
    blockCommands.toggleCodeBlock(view);
    await settled();
    expect(view.state.doc.toString()).toBe("- p\n\n  ```\n    a\n  bcd\n  ```");
    expect(view.dom.textContent).toContain("bcd");
  } finally {
    unmount(view);
  }
});
