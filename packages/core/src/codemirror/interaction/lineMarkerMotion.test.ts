// @vitest-environment jsdom
// Arrow Right from the end of a line lands after the next line's marker, never
// in front of it, and Arrow Left returns the same way.
import { afterEach, describe, expect, it } from "vitest";

import { caret, destroyEditors, makeEditor, makeFullEditor, text } from "../core/editorTestHarness";
import { cursorVisibleCharLeft, cursorVisibleCharRight, selectVisibleCharRight } from "./cursorModel";

describe("arrow keys across the start of a marked line", () => {
  afterEach(destroyEditors);

  it.each([
    ["a bullet", "one\n- two"],
    ["a number", "one\n\n12. two"],
    ["a task", "one\n- [ ] two"],
    ["a heading", "one\n## two"],
    ["a nested bullet", "- one\n  - two"],
    ["a quoted bullet", "> one\n> - two"],
    ["bold text", "one\n**two**"],
    ["plain text", "one\ntwo"],
  ])("Right never passes over the first letter of %s", (_name, doc) => {
    const text = doc.indexOf("two");
    const view = makeEditor(doc, doc.indexOf("one") + 3);
    const stops: number[] = [];
    while (caret(view) < text + 1) {
      cursorVisibleCharRight(view);
      stops.push(caret(view));
    }
    // The stop before the last is in front of the first letter, as drawn:
    // the text's start, or the far side of a marker hidden there.
    expect(stops[stops.length - 1]).toBe(text + 1);
    expect(doc.slice(stops[stops.length - 2], text).replace(/[*]/g, "")).toBe("");
  });

  it.each(["one\n- two", "one\n- [ ] two", "one\n## two"])("Right from the line above %j reaches the text itself, and Left returns", (doc) => {
    const view = makeEditor(doc, 3);
    cursorVisibleCharRight(view);
    expect(caret(view)).toBe(doc.indexOf("two"));
    cursorVisibleCharLeft(view);
    expect(caret(view)).toBe(3);
  });

  it("Shift+Right from the line above selects the line break and the marker", () => {
    const doc = "one\n- two";
    const view = makeEditor(doc, 3);
    selectVisibleCharRight(view);
    const { from, to } = view.state.selection.main;
    expect([from, to]).toEqual([3, doc.indexOf("two")]);
  });

  it("a marker in the middle of a line is still stepped over with its letter", () => {
    const doc = "a **b** c";
    const view = makeEditor(doc, 1);
    cursorVisibleCharRight(view);
    expect(caret(view)).toBe(2);
    cursorVisibleCharRight(view);
    expect(caret(view)).toBe(doc.indexOf("b") + 1);
  });
});

describe("arrow keys onto a line that starts with drawn content", () => {
  afterEach(destroyEditors);

  // Only a line's markers are stepped over on arrival. A formula, an image
  // or a block at the start of the line is its first character: the caret
  // lands in front of it, and the next press passes it.
  it.each([
    ["a formula", "x\n$a+b$ y"],
    ["an image", "x\n![i](a.png) y"],
    ["a block formula", "x\n$$\nx\n$$\ny"],
  ])("Right from the line above %s lands in front of it", (_name, doc) => {
    const view = makeFullEditor(doc, 1);
    cursorVisibleCharRight(view);
    expect(caret(view)).toBe(2);
  });

  it("Shift+Right from the line above a formula selects only the line break", () => {
    const view = makeFullEditor("x\n$a+b$ y", 1);
    selectVisibleCharRight(view);
    const { from, to } = view.state.selection.main;
    expect([from, to]).toEqual([1, 2]);
  });

  it("the space after an image that starts a line is its own character", () => {
    const doc = "![i](a.png) y";
    const view = makeFullEditor(doc, 0);
    cursorVisibleCharRight(view);
    expect(caret(view)).toBe(doc.indexOf(" "));
    view.dispatch(view.state.replaceSelection("Z"));
    expect(text(view)).toBe("![i](a.png)Z y");
  });

  it("a bullet before an image is still stepped over", () => {
    const view = makeFullEditor("x\n- ![i](a.png) y", 1);
    cursorVisibleCharRight(view);
    expect(caret(view)).toBe(4);
  });

  // A diagram is drawn as one block, like a block formula: from the line
  // above the caret stops in front of it, never inside its fence, where the
  // source would show.
  it("Right from the line above a diagram lands in front of it, as for a block formula", () => {
    const doc = "x\n```mermaid\ngraph\n```\ny";
    const view = makeFullEditor(doc, 1);
    cursorVisibleCharRight(view);
    expect(caret(view)).toBe(2);
    cursorVisibleCharRight(view);
    expect(caret(view)).toBe(doc.indexOf("y"));
  });
});

// A marker nested inside another (a quote in an item, a heading in a quote)
// is part of the line's prefix too. Typing where the caret lands must go in
// front of the text, never between two markers or a marker and its space.
describe("arrow keys onto a line of nested markers", () => {
  afterEach(destroyEditors);

  it.each([
    ["a quote in a bullet", "x\n- > quoted", "x\n- > Zquoted"],
    ["a heading in a bullet", "x\n- # Head", "x\n- # ZHead"],
    ["a heading in a quote", "x\n> # Head", "x\n> # ZHead"],
    ["a heading in a numbered item", "x\n1. ## Head", "x\n1. ## ZHead"],
    ["a heading in a bullet in a quote", "x\n> - # Head", "x\n> - # ZHead"],
    ["a quote in a quote", "x\n> > quoted", "x\n> > Zquoted"],
    ["a bullet in a bullet", "x\n- - inner", "x\n- - Zinner"],
    ["a quoted bullet in a bullet", "x\n- > - inner", "x\n- > - Zinner"],
    ["a task, whose text may look like a heading", "x\n- [ ] # Head", "x\n- [ ] Z# Head"],
    ["a quote two spaces into a bullet", "x\n-  > quoted", "x\n-  > Zquoted"],
  ])("Right from the line above %s, then typing, keeps the structure", (_name, doc, typed) => {
    const view = makeFullEditor(doc, 1);
    cursorVisibleCharRight(view);
    view.dispatch(view.state.replaceSelection("Z"));
    expect(text(view)).toBe(typed);
  });

  it.each(["x\n> # Head", "x\n- # Head", "x\n- > Head", "x\n> > Head"])("Left from the text of %j returns to the line above", (doc) => {
    const view = makeFullEditor(doc, doc.indexOf("Head"));
    cursorVisibleCharLeft(view);
    expect(caret(view)).toBe(1);
  });
});
