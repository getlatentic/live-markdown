// @vitest-environment jsdom
// A block of math is drawn over its `$$` lines, so a line join next to it
// must never pull text onto a `$$` line: that line stops opening or closing
// the block. As at a code fence, the press stops at the block instead, and
// an empty block goes whole.
import { afterEach, describe, expect, it } from "vitest";

import { caret, destroyEditors, makeFullEditor, text } from "../core/editorTestHarness";
import { visibleBackspace, visibleDeleteForward } from "../interaction/deleteNormalizer";

const DOC = "para\n$$\nx\n$$\nafter";
const blockFrom = DOC.indexOf("$$");
const blockTo = DOC.lastIndexOf("$$") + 2;

describe("joining a line onto a block of math", () => {
  afterEach(destroyEditors);

  it("Delete at the end of the line above parks at the block, no edit", () => {
    const view = makeFullEditor(DOC, "para".length);
    expect(visibleDeleteForward(view)).toBe(true);
    expect(text(view)).toBe(DOC);
    expect(caret(view)).toBe(blockFrom);
  });

  it("a second Delete takes the block whole", () => {
    const view = makeFullEditor(DOC, "para".length);
    visibleDeleteForward(view);
    visibleDeleteForward(view);
    expect(text(view)).not.toContain("$$");
    expect(text(view)).toContain("para");
    expect(text(view)).toContain("after");
  });

  it("Backspace at the start of the line below parks at the block, no edit", () => {
    const view = makeFullEditor(DOC, DOC.indexOf("after"));
    expect(visibleBackspace(view)).toBe(true);
    expect(text(view)).toBe(DOC);
    expect(caret(view)).toBe(blockTo);
  });

  it("a second Backspace takes the block whole", () => {
    const view = makeFullEditor(DOC, DOC.indexOf("after"));
    visibleBackspace(view);
    visibleBackspace(view);
    expect(text(view)).not.toContain("$$");
    expect(text(view)).toContain("para");
    expect(text(view)).toContain("after");
  });

  it("an empty block approached from below is deleted whole", () => {
    const doc = "para\n$$\n$$\nafter";
    const view = makeFullEditor(doc, doc.indexOf("after"));
    visibleBackspace(view);
    expect(text(view)).toBe("para\nafter");
  });

  it("an empty block approached from above is deleted whole", () => {
    const doc = "para\n$$\n$$\nafter";
    const view = makeFullEditor(doc, "para".length);
    visibleDeleteForward(view);
    expect(text(view)).toBe("para\nafter");
  });

  it("an empty block that ends the document, approached from above, goes with the line break before it", () => {
    const doc = "para\n$$\n$$";
    const view = makeFullEditor(doc, "para".length);
    visibleDeleteForward(view);
    expect(text(view)).toBe("para");
    expect(caret(view)).toBe("para".length);
  });

  it("a `$$` line inside a code block is text, and joins as text", () => {
    const doc = "```\npara\n$$\n```";
    const view = makeFullEditor(doc, doc.indexOf("para") + 4);
    visibleDeleteForward(view);
    expect(text(view)).toBe("```\npara$$\n```");
  });
});
