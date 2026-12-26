// @vitest-environment jsdom
/**
 * A heading written after a list marker, as in `- # Head`. Its hashes are the
 * line's innermost marker: a key takes them whole or carries them along, and
 * never leaves one as text.
 */
import { afterEach, describe, expect, it } from "vitest";

import { destroyEditors, makeEditor, text } from "../core/editorTestHarness";
import { blockCommands } from "../format/blockCommands";
import { formatCommands } from "../format/formatCommands";
import { marked, mount, press, unmount } from "./drive";

function pressed(key: string, before: string): string {
  const view = mount(before);
  press(view, key);
  const after = marked(view);
  unmount(view);
  return after;
}

describe("Backspace at a heading in an item", () => {
  it.each([
    ["- # ‸Head", "- ‸Head"],
    ["1. ### ‸Head", "1. ‸Head"],
    ["x\n- # ‸Head", "x\n- ‸Head"],
    ["- one\n- # ‸Head", "- one\n- ‸Head"],
    ["- one\n  - ## ‸Head", "- one\n  - ‸Head"],
    ["- - # ‸Head", "- - ‸Head"],
    ["> - # ‸Head", "> - ‸Head"],
    ["- > # ‸Head", "- > ‸Head"],
    ["- # ‸", "- ‸"],
  ])("takes the hashes whole: %j gives %j", (before, after) => {
    expect(pressed("Backspace", before)).toBe(after);
  });

  it("takes a character inside the heading's text", () => {
    expect(pressed("Backspace", "- # He‸ad")).toBe("- # H‸ad");
  });

  it("leaves hashes that are a task's text to be deleted one by one", () => {
    expect(pressed("Backspace", "- [ ] # ‸Head")).toBe("- [ ] #‸Head");
  });
});

describe("Delete from the line above a heading in an item", () => {
  it.each([
    ["x‸\n- # Head", "x‸Head"],
    ["- one‸\n1. ## Head", "- one‸Head"],
    ["x‸\n> - # Head", "x‸Head"],
    ["x‸\n- > # Head", "x‸Head"],
    ["x‸\n- - # Head", "x‸Head"],
    ["x‸\n- # ", "x‸"],
  ])("joins the text without its markers: %j gives %j", (before, after) => {
    expect(pressed("Delete", before)).toBe(after);
  });
});

describe("Enter in front of a heading in an item", () => {
  it.each([
    ["- ‸text", "- \n- ‸text"],
    ["- # ‸Head", "- \n- # ‸Head"],
    ["1. ## ‸Head", "1. \n2. ## ‸Head"],
    ["> - # ‸Head", "> - \n> - # ‸Head"],
    ["- > # ‸Head", "- >\n  > # ‸Head"],
    ["- #  ‸Head", "- \n- #  ‸Head"],
  ])("moves the text down whole, as in an item with none: %j gives %j", (before, after) => {
    expect(pressed("Enter", before)).toBe(after);
  });

  it("keeps an empty item apart from the paragraph above", () => {
    expect(pressed("Enter", "x\n- # ‸Head")).toBe("x\n\n- \n- # ‸Head");
  });

  it("splits the text inside the heading", () => {
    expect(pressed("Enter", "- # He‸ad")).toBe("- # He\n- ‸ad");
  });
});

describe("formatting a heading in an item", () => {
  afterEach(destroyEditors);

  it.each([
    ["- # Head", "toggleHeading1", "- Head"],
    ["- # Head", "toggleHeading2", "- ## Head"],
    ["> 1. ### Head", "toggleHeading1", "> 1. # Head"],
    ["- > ## Head", "toggleHeading2", "- > Head"],
    ["- plain", "toggleHeading1", "# plain"],
  ] as const)("%j with %s gives %j", (doc, command, after) => {
    const view = makeEditor(doc, doc.length);
    blockCommands[command](view);
    expect(text(view)).toBe(after);
  });

  it("bolds the text, not the hashes", () => {
    const view = makeEditor("- # Head", 0);
    view.dispatch({ selection: { anchor: 0, head: 8 } });
    formatCommands.toggleBold(view);
    expect(text(view)).toBe("- # **Head**");
  });
});
