// @vitest-environment jsdom
import { EditorSelection } from "@codemirror/state";
import { afterEach, describe, expect, it } from "vitest";

import { cursorVisibleCharLeft } from "./cursorModel";
import { blockPrefixEnd, visibleBackspace, visibleDeleteForward } from "./deleteNormalizer";
import { destroyEditors, makeEditor, text } from "../core/editorTestHarness";
import { armedTable, armedTableField } from "../table/tableArmed";
import { tableField } from "../table/tableField";

describe("delete — caret beyond a hidden marker never breaks the construct", () => {
  afterEach(destroyEditors);

  // `**Compose**` — e at 8, closing ** hidden at (9,11). Caret positions 9
  // (before the closing marker) and 11 (after it, where an end-of-line click
  // lands) render identically: "after the word". The invariant — backspace
  // deletes the visible char, never a marker — must hold from BOTH.

  it("backspace with the caret before the closing ** deletes just the char", () => {
    const view = makeEditor("**Compose**", 9);
    visibleBackspace(view);
    expect(text(view)).toBe("**Compos**");
  });

  it("backspace with the caret after the closing ** (EOL click) deletes just the char", () => {
    const view = makeEditor("**Compose**", 11);
    visibleBackspace(view);
    expect(text(view)).toBe("**Compos**");
  });

  it("backspace after arrow-left from the next line deletes just the char", () => {
    const doc = "**Compose**\nx";
    const view = makeEditor(doc, 12);
    cursorVisibleCharLeft(view);
    visibleBackspace(view);
    expect(text(view)).toBe("**Compos**\nx");
  });

  it("forward-delete with the caret at line start (before opening **) deletes just the char", () => {
    const view = makeEditor("**Compose**", 0);
    visibleDeleteForward(view);
    expect(text(view)).toBe("**ompose**");
  });

  it("backspacing the whole word from the outside edge still collapses the span", () => {
    const view = makeEditor("**C**", 5);
    visibleBackspace(view);
    expect(text(view)).toBe("");
  });

  it("backspace at the visible start of the first line is a no-op", () => {
    // Caret between the hidden opening ** and the C — visually the start of
    // the document. There is no visible char before it to delete.
    const view = makeEditor("**Compose**", 2);
    visibleBackspace(view);
    expect(text(view)).toBe("**Compose**");
  });

  it("deletes a whole emoji cluster, not half a surrogate pair", () => {
    const doc = "**a🎉**";
    const view = makeEditor(doc, doc.length);
    visibleBackspace(view);
    expect(text(view)).toBe("**a**");
  });
});

describe("blockPrefixEnd", () => {
  afterEach(destroyEditors);

  /** The prefix length of the last line of `doc`. */
  function prefixOfLastLine(doc: string): number {
    const view = makeEditor(doc, 0);
    const line = view.state.doc.line(view.state.doc.lines);
    return blockPrefixEnd(view.state, line) - line.from;
  }

  it("measures list / heading / quote markers so a line-join keeps inline content", () => {
    expect(prefixOfLastLine("- **B**: xyz")).toBe(2); // "- "
    expect(prefixOfLastLine("* item")).toBe(2);
    expect(prefixOfLastLine("+ item")).toBe(2);
    expect(prefixOfLastLine("1. **B**")).toBe(3); // "1. "
    expect(prefixOfLastLine("1) item")).toBe(3);
    expect(prefixOfLastLine("## **H**")).toBe(3); // "## "
    expect(prefixOfLastLine("> quote")).toBe(2);
    expect(prefixOfLastLine("- a\n  - nested")).toBe(4); // indent + "- "
    expect(prefixOfLastLine("- [ ] task")).toBe(6); // marker and checkbox
  });

  it("is zero when the line starts with inline content (no block prefix to skip)", () => {
    expect(prefixOfLastLine("**B**: xyz")).toBe(0);
    expect(prefixOfLastLine("plain text")).toBe(0);
    expect(prefixOfLastLine("")).toBe(0);
  });

  it("is zero for list-like text that continues a paragraph", () => {
    expect(prefixOfLastLine("some text\n2. foo")).toBe(0);
  });

  it("is zero in indented code", () => {
    expect(prefixOfLastLine("    a\n    - b")).toBe(0);
  });

  it("ends where the container's content starts on the first line of indented code", () => {
    expect(prefixOfLastLine(">     code")).toBe(2);
    expect(prefixOfLastLine("- g\n\n      code")).toBe(2);
    expect(prefixOfLastLine("> - g\n>\n>       code")).toBe(4);
  });

  it("is zero for an indented line with no marker", () => {
    expect(prefixOfLastLine("a\n\n  b")).toBe(0);
  });
});

describe("line joins keep text the parser does not call a marker", () => {
  afterEach(destroyEditors);

  it("backspace before list-like paragraph text joins without eating it", () => {
    const doc = "some text\n2. foo";
    const view = makeEditor(doc, doc.indexOf("2."));
    visibleBackspace(view);
    expect(text(view)).toBe("some text2. foo");
  });

  it("backspace at the start of an indented code line joins the lines and keeps the code", () => {
    const doc = "    a\n    - b";
    const view = makeEditor(doc, doc.indexOf("\n") + 1);
    visibleBackspace(view);
    expect(text(view)).toBe("    a    - b");
  });

  it("delete on the empty line above a quote's code leaves the code in its block", () => {
    const doc = ">\n>     code";
    const view = makeEditor(doc, 1);
    visibleDeleteForward(view);
    expect(text(view)).toBe(">     code");
  });

  it("backspace on a line continuing a quote joins without eating the number", () => {
    // `2.` cannot break into a paragraph, so the line continues the quote's.
    const doc = "> a\n> 2. b";
    const view = makeEditor(doc, doc.indexOf("2."));
    visibleBackspace(view);
    expect(text(view)).toBe("> a2. b");
  });
});

describe("visibleBackspace — line-join keeps inline markers", () => {
  afterEach(destroyEditors);

  it("backspacing in front of bold takes the bullet, the indent, then joins — never eats the **", () => {
    const doc = "- **A**: xyz\n- **B**: xyz";
    const view = makeEditor(doc, doc.lastIndexOf("B"));
    visibleBackspace(view);
    expect(text(view)).toBe("- **A**: xyz\n  **B**: xyz");
    visibleBackspace(view);
    expect(text(view)).toBe("- **A**: xyz\n**B**: xyz");
    visibleBackspace(view);
    expect(text(view)).toBe("- **A**: xyz**B**: xyz");
  });

  it("joins a bold paragraph line without eating its leading **", () => {
    const doc = "first line\n**B**: xyz";
    const view = makeEditor(doc, doc.indexOf("B"));
    visibleBackspace(view);
    expect(text(view)).toBe("first line**B**: xyz");
  });

  it("still deletes a single visible char mid-line (line-join branch not triggered)", () => {
    const view = makeEditor("hello", 3);
    visibleBackspace(view);
    expect(text(view)).toBe("helo");
  });
});

describe("visibleDeleteForward — forward line-join keeps inline markers", () => {
  afterEach(destroyEditors);

  it("Delete at the end of bold joins the next line's bold into one", () => {
    const doc = "**A**\n**B**";
    const view = makeEditor(doc, doc.indexOf("\n")); // caret at end of line 1
    visibleDeleteForward(view);
    expect(text(view)).toBe("**AB**"); // `**A****B**` would show its middle markers
  });

  it("Delete at a bullet line's end joins the next item, dropping its bullet not its bold", () => {
    const doc = "- **A**: xyz\n- **B**: xyz";
    const view = makeEditor(doc, doc.indexOf("\n"));
    visibleDeleteForward(view);
    expect(text(view)).toBe("- **A**: xyz**B**: xyz");
  });

  it("still deletes a single visible char mid-line", () => {
    const view = makeEditor("hello", 0);
    visibleDeleteForward(view);
    expect(text(view)).toBe("ello");
  });
});

describe("delete-normalizer — empty styled span collapses entirely", () => {
  afterEach(destroyEditors);

  it("backspacing out the only char of **X** removes the whole construct", () => {
    const view = makeEditor("**X**", 3); // caret after X
    visibleBackspace(view);
    expect(text(view)).toBe("");
  });

  it("forward-deleting the only char of **X** removes the whole construct", () => {
    const view = makeEditor("**X**", 2); // caret before X
    visibleDeleteForward(view);
    expect(text(view)).toBe("");
  });
});

describe("delete-normalizer — two-step table delete (never edits hidden source)", () => {
  afterEach(destroyEditors);

  const DOC = "| A | B |\n| --- | --- |\n| 1 | 2 |\n\npara";
  const TABLE_END = DOC.indexOf("\n\npara");

  it("Backspace below a table parks + arms the table (first press, no edit)", () => {
    const view = makeEditor(DOC, DOC.indexOf("para"), [tableField, armedTableField]);
    visibleBackspace(view);
    expect(text(view)).toBe(DOC); // nothing deleted on the first press
    const sel = view.state.selection.main;
    expect(sel.empty).toBe(true);
    expect(sel.head).toBe(TABLE_END); // caret parked just past the table
    expect(armedTable(view.state)).toEqual({ from: 0, edge: "end" }); // and armed
  });

  it("a second Backspace (caret at the table's end) removes the table cleanly", () => {
    const view = makeEditor(DOC, DOC.indexOf("para"), [tableField, armedTableField]);
    visibleBackspace(view); // press 1: park + arm
    visibleBackspace(view); // press 2: delete
    expect(text(view)).toBe("\n\npara");
    expect(armedTable(view.state)).toBeNull(); // the edit disarmed
  });

  // The empty line above a table keeps nothing apart: GFM reads a header
  // under a paragraph as a table. So Delete closes it, and only then parks.
  it("Delete above a table closes the empty line, then parks + arms its start edge", () => {
    const doc = "para\n\n| A | B |\n| --- | --- |\n| 1 | 2 |";
    const closed = "para\n| A | B |\n| --- | --- |\n| 1 | 2 |";
    const view = makeEditor(doc, "para".length, [tableField, armedTableField]); // caret at end of "para"
    visibleDeleteForward(view);
    expect(text(view)).toBe(closed);
    expect(armedTable(view.state)).toBeNull();
    visibleDeleteForward(view);
    expect(text(view)).toBe(closed);
    const sel = view.state.selection.main;
    expect(sel.empty).toBe(true);
    expect(sel.head).toBe(closed.indexOf("| A")); // caret parked just before the table
    expect(armedTable(view.state)).toEqual({ from: closed.indexOf("| A"), edge: "start" });
  });
});

describe("below the fold — positions the viewport-driven parse never reached", () => {
  afterEach(destroyEditors);

  /** Enough prose that the opening frame's parse stops well short of `tail`. */
  function farDown(tail: string): string {
    const filler = Array.from({ length: 400 }, (_, i) => `paragraph line ${i}`).join("\n\n");
    return `${filler}\n\n${tail}`;
  }

  it("collapses an emptied styled span the parser has not reached yet", () => {
    const doc = farDown("**X**");
    const view = makeEditor(doc, doc.length - 2); // caret after X
    visibleBackspace(view);
    expect(text(view)).toBe(farDown(""));
  });
});

describe("delete — a selection goes whole, even when it empties a styled span", () => {
  afterEach(destroyEditors);

  const doc = "**Title Slide**\nMy name is Tosin Amuda, and I will be presenting";

  it("deletes a bold title and the text after it, not just the title", () => {
    const view = makeEditor(doc, 0);
    view.dispatch({ selection: EditorSelection.range(0, doc.length) });
    visibleBackspace(view);
    expect(text(view)).toBe("");
  });

  it("deletes from inside the text through a bold span that follows", () => {
    const tail = "keep this **bold** and";
    const view = makeEditor(tail, 0);
    view.dispatch({ selection: EditorSelection.range(5, 18) });
    visibleBackspace(view);
    expect(text(view)).toBe("keep  and");
  });
});

describe("backspace at the start of a heading", () => {
  afterEach(destroyEditors);

  it("removes the empty line above and keeps the heading", () => {
    const doc = "Intro\n\n## Opening and title slide";
    const view = makeEditor(doc, doc.indexOf("Opening"));
    visibleBackspace(view);
    expect(text(view)).toBe("Intro\n## Opening and title slide");
    expect(view.state.selection.main.head).toBe("Intro\n## ".length);
  });

  it("removes only one empty line at a time", () => {
    const doc = "Intro\n\n\n## Opening";
    const view = makeEditor(doc, doc.indexOf("Opening"));
    visibleBackspace(view);
    expect(text(view)).toBe("Intro\n\n## Opening");
  });

  it("joins the line above when it has words, in one press", () => {
    const doc = "Intro\n## Opening";
    const view = makeEditor(doc, doc.indexOf("Opening"));
    visibleBackspace(view);
    expect(text(view)).toBe("IntroOpening");
    expect(view.state.selection.main.head).toBe("Intro".length);
  });

  it("still takes a list item's bullet first, even below an empty line", () => {
    const doc = "Intro\n\n- item";
    const view = makeEditor(doc, doc.indexOf("item"));
    visibleBackspace(view);
    expect(text(view)).toBe("Intro\n\nitem");
  });
});

describe("a quote's marker is the > and one space", () => {
  afterEach(destroyEditors);

  it("backspace after the marker joins and keeps the text's own leading space", () => {
    const doc = "a\n>  text";
    const view = makeEditor(doc, doc.indexOf("> ") + 2);
    visibleBackspace(view);
    expect(text(view)).toBe("a text");
  });
});
