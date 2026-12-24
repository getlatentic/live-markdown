// @vitest-environment jsdom
/** Keys from the very start of a line, in front of its hidden markers: they
 *  act on the text the reader sees there and never take a marker apart. */
import { afterEach, describe, expect, it } from "vitest";

import { destroyEditors, makeEditor, text } from "../core/editorTestHarness";
import { deleteWordForward } from "./groupDelete";
import { visibleBackspace, visibleDeleteForward } from "./deleteNormalizer";
import { nextVisiblePosition, previousVisiblePosition } from "./visiblePosition";

afterEach(destroyEditors);

const LINES = ["> # Head", "- # Head", "- > Head", "> > Head", "1. ## Head", "> - # Head", "- [ ] Head", "# Head", "> Head", "- Head"];

describe("from the start of a line with markers", () => {
  it.each(LINES)("Right never lands inside the markers of %j", (doc) => {
    const view = makeEditor(doc, 0);
    expect(nextVisiblePosition(view, 0)).toBeGreaterThanOrEqual(doc.indexOf("Head"));
  });

  it.each(LINES)("Delete keeps the markers of %j", (doc) => {
    const view = makeEditor(doc, 0);
    visibleDeleteForward(view);
    expect(text(view).startsWith(doc.slice(0, doc.indexOf("Head")))).toBe(true);
  });

  it.each(LINES)("deleting a word forward takes the first word of %j", (doc) => {
    const view = makeEditor(`${doc} world`, 0);
    deleteWordForward(view);
    expect(text(view)).toBe(`${doc.slice(0, doc.indexOf("Head"))} world`);
  });
});

describe("Left into a line's markers", () => {
  it.each([">> **b**", ">>> **b**", "> >> **b**", "> > **b**", ">> # **b**", ">> - **b**", "- **b**", "# **b**"])("goes from the text of %j to the line above", (line) => {
    const doc = `p\n${line}`;
    const view = makeEditor(doc, doc.length - 2);
    const text = previousVisiblePosition(view, doc.length - 2);
    expect(text).toBe(doc.length - 3);
    expect(previousVisiblePosition(view, text)).toBe(1);
  });

  it("stays at the text on the first line", () => {
    const view = makeEditor(">> **b**", 5);
    expect(previousVisiblePosition(view, 5)).toBe(3);
  });
});

describe("text joined onto a heading with no text or space", () => {
  it.each([
    ["#\nq", "# q"],
    ["- > #\nq", "- > # q"],
    ["> - ##\nq", "> - ## q"],
  ])("stays the heading's text: %j gives %j", (doc, joined) => {
    const below = makeEditor(doc, doc.indexOf("\n"));
    visibleDeleteForward(below);
    expect(text(below)).toBe(joined);
    const above = makeEditor(doc, doc.length - 1);
    visibleBackspace(above);
    expect(text(above)).toBe(joined);
  });
});

it("Backspace after a heading's closing hashes and a space takes the space", () => {
  const view = makeEditor("## a # ", 7);
  visibleBackspace(view);
  expect(text(view)).toBe("## a #");
});

describe("Left beside a heading's closing hashes", () => {
  it.each([
    ["*\t# #", 5, 4],
    ["  # #", 4, 3],
    ["*\t**b**", 4, 2],
  ])("never goes right or in front of the marker: %j from %i", (doc, from, least) => {
    const to = previousVisiblePosition(makeEditor(doc, from), from);
    expect(to).toBeLessThanOrEqual(from);
    expect(to).toBeGreaterThanOrEqual(least);
  });
});
