// @vitest-environment jsdom
// interaction-spec §12.1–.3 — fence lines are structure, not text.
import { afterEach, describe, expect, it } from "vitest";

import { visibleBackspace, visibleDeleteForward } from "../interaction/deleteNormalizer";
import { destroyEditors, makeEditor, text } from "../core/editorTestHarness";
import { pressing } from "../lineKeys/drive";

describe("fence delete walls (§12.1)", () => {
  afterEach(destroyEditors);

  it("backspace at the first content line start is a no-op", () => {
    const doc = "above\n```\ncode\n```";
    const view = makeEditor(doc, doc.indexOf("code"));
    expect(visibleBackspace(view)).toBe(true);
    expect(text(view)).toBe(doc);
  });

  it("forward-delete at the last content line end is a no-op", () => {
    const doc = "```\ncode\n```\nafter";
    const view = makeEditor(doc, doc.indexOf("code") + 4);
    expect(visibleDeleteForward(view)).toBe(true);
    expect(text(view)).toBe(doc);
  });

  it("interior code lines join plainly — no list-prefix eating", () => {
    // "- looks like a bullet" inside code is code; the join must remove just
    // the newline, never a pseudo list marker.
    const doc = "```\nfirst\n- second\n```";
    const view = makeEditor(doc, doc.indexOf("- second"));
    visibleBackspace(view);
    expect(text(view)).toBe("```\nfirst- second\n```");
  });

  it("backspacing into an effectively empty block deletes it whole", () => {
    const doc = "above\n```\n\n```";
    const view = makeEditor(doc, doc.indexOf("\n\n```") + 1); // caret on the empty content line
    visibleBackspace(view);
    // A trailing block takes its preceding newline with it — no dangling
    // empty line; the caret rests at the end of the text above.
    expect(text(view)).toBe("above");
    expect(view.state.selection.main.head).toBe("above".length);
  });
});

describe("fence two-step approach (§12.2)", () => {
  afterEach(destroyEditors);

  it("backspace after the block parks at the content end, no edit", () => {
    const doc = "```\ncode\n```\nafter";
    const view = makeEditor(doc, doc.indexOf("after"));
    expect(visibleBackspace(view)).toBe(true);
    expect(text(view)).toBe(doc);
    expect(view.state.selection.main.head).toBe(doc.indexOf("code") + 4);
  });

  it("a second backspace (now inside) deletes code, not the fence", () => {
    const doc = "```\ncode\n```\nafter";
    const view = makeEditor(doc, doc.indexOf("after"));
    visibleBackspace(view); // park
    visibleBackspace(view); // delete 'e'
    expect(text(view)).toBe("```\ncod\n```\nafter");
  });

  it("forward-delete before the block parks at the content start", () => {
    const doc = "before\n```\ncode\n```";
    const view = makeEditor(doc, "before".length);
    expect(visibleDeleteForward(view)).toBe(true);
    expect(text(view)).toBe(doc);
    expect(view.state.selection.main.head).toBe(doc.indexOf("code"));
  });

  it("an empty block approached from below is deleted whole", () => {
    const doc = "```\n\n```\nafter";
    const view = makeEditor(doc, doc.indexOf("after"));
    visibleBackspace(view);
    expect(text(view)).toBe("after");
  });
});

describe("fence line above (§12.3)", () => {
  afterEach(destroyEditors);

  it("backspace on an empty line above a block removes that line", () => {
    const doc = "above\n\n```\ncode\n```";
    const view = makeEditor(doc, doc.indexOf("\n```"));
    visibleBackspace(view);
    expect(text(view)).toBe("above\n```\ncode\n```");
  });
});

describe("fences below the fold (§12.1)", () => {
  afterEach(destroyEditors);

  /** A document whose code block sits past the parsed viewport. */
  function longDocWithFenceAtEnd() {
    const filler = Array.from({ length: 400 }, (_, i) => `paragraph line ${i}`).join("\n\n");
    return `${filler}\n\n\`\`\`\ncode\n\`\`\``;
  }

  it("walls the same at the end of a long document as at the top of a short one", () => {
    // `syntaxTree` only returns what the viewport has driven the parser
    // through — about 3,000 characters here, against a document of 8,000 — so
    // asking it about a fence further down answered "there is no fence" and
    // backspace merged the block into the prose above.
    //
    // The same gap is what made these tests flaky: jsdom reports a viewport of
    // a few hundred characters whatever the document holds, so whether the
    // parse reached the caret came down to timing under load.
    const doc = longDocWithFenceAtEnd();
    const view = makeEditor(doc, doc.lastIndexOf("code"));

    expect(visibleBackspace(view)).toBe(true);
    expect(text(view)).toBe(doc);
  });

  it("still deletes inside that block rather than walling everything", () => {
    // The wall must not become "backspace does nothing down here".
    const doc = longDocWithFenceAtEnd();
    const view = makeEditor(doc, doc.lastIndexOf("code") + 4);

    visibleBackspace(view);
    expect(text(view)).toBe(doc.replace(/code$/m, "cod"));
  });
});


describe("a fence with no closer, which runs to the end of the document", () => {
  afterEach(destroyEditors);

  it("keeps its code when Backspace starts its first line", () => {
    const doc = "```\ncode\nmore";
    const view = makeEditor(doc, doc.indexOf("code"));
    expect(visibleBackspace(view)).toBe(true);
    expect(text(view)).toBe(doc);
  });

  it("keeps its code when Delete ends the line above it", () => {
    const doc = "above\n\n```\ncode\nmore";
    const view = makeEditor(doc, doc.indexOf("\n```"));
    visibleDeleteForward(view);
    expect(text(view)).toBe(doc);
  });

  it("goes whole when it holds no code", () => {
    const doc = "above\n```\n";
    const view = makeEditor(doc, doc.length);
    visibleBackspace(view);
    expect(text(view)).toBe("above");
  });
});

describe("Backspace in the indent in front of an opening fence", () => {
  afterEach(destroyEditors);

  it.each([
    ["at the margin", "p\n ~~~\ncode\n~~~", "p\n ".length + 1, "p\n~~~\ncode\n~~~"],
    ["in a list item", "- a\n\n   ```\n   code\n   ```\n- b", "- a\n\n   ".length, "- a\n\n  ```\n   code\n   ```\n- b"],
  ])("takes a space and keeps the fence on its line %s", (_name, doc, caret, after) => {
    const view = makeEditor(doc, caret);
    visibleBackspace(view);
    expect(text(view)).toBe(after);
  });
});

describe("Delete into an empty fence that follows a list marker", () => {
  // Only the fence goes: the line break after it stays, so the lines below
  // keep their own items and their own text.
  it.each([
    ["an ordered item", "5.‸\n6. ```\n   ```\n7. x", "5.\n6. ‸\n7. x"],
    ["a bullet item", "- a‸\n- ```\n  ```\n- x", "- a\n- ‸\n- x"],
    ["an item in a quote", "> 5.‸\n> 6. ```\n>    ```\n> 7. x", "> 5.\n> 6. ‸\n> 7. x"],
    ["a fence in a quote written without a space, which the next line does not close", ">5.‸\n>6. ```\n>   ```\n>7. x", ">5.\n>6. ‸\n>   ```\n>7. x"],
    ["a fence the next line does not continue", ">5.‸\n>6. ```\n>   w1\n>   ```", ">5.\n>6. ‸\n>   w1\n>   ```"],
  ])("leaves the line break after %s", (_name, doc, after) => {
    expect(pressing(doc, "Delete")).toBe(after);
  });
});
