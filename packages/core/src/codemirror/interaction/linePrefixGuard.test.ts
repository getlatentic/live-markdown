// @vitest-environment jsdom
/**
 * A selection can start in front of a line's hidden marker: Shift-⌘-← and a
 * triple click put its start at the line's start, before the `# ` the reader
 * never sees. Deleting or typing over it removes the selected text, and the
 * line keeps its marker.
 */
import { afterEach, describe, expect, it } from "vitest";

import { marked, mount, paste, press, type, unmount } from "../lineKeys/drive";
import type { EditorView } from "@codemirror/view";

let view: EditorView | null = null;
afterEach(() => {
  if (view) unmount(view);
  view = null;
});

describe("a selection that starts in front of the line's marker", () => {
  it.each([
    ["Delete", "Delete"],
    ["Backspace", "Backspace"],
  ])("%s removes the selected heading text and keeps the heading", (_name, key) => {
    view = mount("«# Untitled» Research Proposal");
    press(view, key);
    expect(marked(view)).toBe("# ‸ Research Proposal");
  });

  it("typing replaces the selected title and the line stays a heading", () => {
    view = mount("«# Untitled»\n\nBody");
    type(view, "Plan");
    expect(marked(view)).toBe("# Plan‸\n\nBody");
  });

  it.each([
    ["- > «#\nT»two", "- > z‸two"],
    ["«- > #\nT»two", "- > z‸two"],
    ["«- #\nT»two", "- z‸two"],
  ])("typing over a heading with no text or space leaves no hash behind: %j", (before, after) => {
    view = mount(before);
    type(view, "z");
    expect(marked(view)).toBe(after);
  });

  it("pasting replaces the selected title and the line stays a heading", () => {
    view = mount("«## Untitled»");
    paste(view, { text: "Plan" });
    expect(marked(view)).toBe("## Plan‸");
  });

  it("cutting the selected title keeps the heading", () => {
    view = mount("«# Untitled»");
    view.dispatch(view.state.update({ ...view.state.replaceSelection(""), userEvent: "delete.cut" }));
    expect(marked(view)).toBe("# ‸");
  });

  it.each([
    ["a bullet", "«- first» item", "- ‸ item"],
    ["a task", "«- [ ] first» item", "- [ ] ‸ item"],
    ["a quote", "«> first» line", "> ‸ line"],
    ["a heading inside a quote", "«> ## first» line", "> ## ‸ line"],
  ])("Delete keeps %s's marker", (_name, doc, result) => {
    view = mount(doc);
    press(view, "Delete");
    expect(marked(view)).toBe(result);
  });

  it("a selection across lines keeps the first line's marker", () => {
    view = mount("«# Title\n\nBody» text");
    press(view, "Delete");
    expect(marked(view)).toBe("# ‸ text");
  });

  it.each(["Delete", "Backspace"])("%s over a whole line and its break takes the marker too", (key) => {
    view = mount("«# Title\n»body");
    press(view, key);
    expect(marked(view)).toBe("‸body");
  });

  it("typing over a whole line and its break keeps the marker", () => {
    view = mount("«# Title\n»body");
    type(view, "Plan");
    expect(marked(view)).toBe("# Plan‸body");
  });

  it("a selection that starts after the marker deletes as before", () => {
    view = mount("# «Untitled» Research");
    press(view, "Delete");
    expect(marked(view)).toBe("# ‸ Research");
  });

  it("a selection of the hidden marker alone is left to the line keys", () => {
    view = mount("«# »Title");
    press(view, "Delete");
    expect(marked(view)).toBe("‸Title");
  });

  it("code keeps its text as typed", () => {
    view = mount("```\n«# not a heading»\n```");
    type(view, "x");
    expect(marked(view)).toBe("```\nx‸\n```");
  });
});
