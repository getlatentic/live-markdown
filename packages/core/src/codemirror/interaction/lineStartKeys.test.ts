// @vitest-environment jsdom
/** Keys from the very start of a line, in front of its hidden markers: they
 *  act on the text the reader sees there and never take a marker apart. */
import { afterEach, describe, expect, it } from "vitest";

import { destroyEditors, makeEditor, text } from "../core/editorTestHarness";
import { deleteWordForward } from "./groupDelete";
import { visibleDeleteForward } from "./deleteNormalizer";
import { nextVisiblePosition } from "./visiblePosition";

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
