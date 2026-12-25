// @vitest-environment jsdom
import { EditorSelection } from "@codemirror/state";
import { afterEach, describe, expect, it } from "vitest";

import { destroyEditors, makeEditor, text } from "../core/editorTestHarness";
import { formatCommands } from "./formatCommands";

function select(view: ReturnType<typeof makeEditor>, from: number, to: number): void {
  view.dispatch({ selection: EditorSelection.range(from, to) });
}

describe("formatCommands — toggle bold / italic / code", () => {
  afterEach(destroyEditors);

  it("wraps a selection in ** and re-selects the content", () => {
    const view = makeEditor("hello", 0);
    select(view, 0, 5);
    formatCommands.toggleBold(view);
    expect(text(view)).toBe("**hello**");
    expect([view.state.selection.main.from, view.state.selection.main.to]).toEqual([2, 7]);
  });

  it("unwraps when the caret is already inside bold (toggle off)", () => {
    const view = makeEditor("**hello**", 4); // caret inside "hello"
    formatCommands.toggleBold(view);
    expect(text(view)).toBe("hello");
  });

  it("inserts empty ** and puts the caret between them on a collapsed selection", () => {
    const view = makeEditor("ab", 1);
    formatCommands.toggleBold(view);
    expect(text(view)).toBe("a****b");
    expect(view.state.selection.main.head).toBe(3); // between the markers
  });

  it("italic uses single * and inline code uses backticks", () => {
    const italic = makeEditor("x", 0);
    select(italic, 0, 1);
    formatCommands.toggleItalic(italic);
    expect(text(italic)).toBe("*x*");

    const code = makeEditor("x", 0);
    select(code, 0, 1);
    formatCommands.toggleInlineCode(code);
    expect(text(code)).toBe("`x`");
  });
});

describe("formatCommands — a selection of a part of styled text", () => {
  afterEach(destroyEditors);

  it.each([
    ["partly bold, forwards: all of it is bold", "a**bc**d", 0, 4, "**abc**d", "ab"],
    ["partly bold, backwards", "a**bc**d", 4, 0, "**abc**d", "ab"],
    ["all bold: only what is selected loses it", "**one two three**", 6, 9, "**one** two **three**", "two"],
    ["a whole bold word and the text beside it", "a **b** c", 0, 9, "**a b c**", "a b c"],
    ["across a link's edge", "a [bc](u)", 0, 4, "**a** [**b**c](u)", "a [b"],
    ["across the edge of italic", "a *b c*", 0, 4, "**a *b*** *c*", "a *b"],
  ])("%s", (_name, before, anchor, head, after, selected) => {
    const view = makeEditor(before, 0);
    select(view, anchor, head);
    formatCommands.toggleBold(view);
    expect(text(view)).toBe(after);
    const { main } = view.state.selection;
    expect(view.state.sliceDoc(main.from, main.to).split("**").join("")).toBe(selected);
    expect(main.head < main.anchor).toBe(head < anchor);
  });
});

describe("formatCommands — a whole line with markers", () => {
  afterEach(destroyEditors);

  it.each([
    ["a bullet", "- one two", "- **one two**"],
    ["a task", "- [ ] one two", "- [ ] **one two**"],
    ["a heading", "## one two", "## **one two**"],
    ["a quoted bullet", "> - one two", "> - **one two**"],
    ["a quote in a bullet", "- > one two", "- > **one two**"],
  ])("on the whole line of %s, bolds the text and keeps the markers", (_name, doc, bolded) => {
    const view = makeEditor(doc, 0);
    select(view, 0, doc.length);
    formatCommands.toggleBold(view);
    expect(text(view)).toBe(bolded);
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe("one two");
  });
});

describe("formatCommands — flanking-safe wrapping (CommonMark)", () => {
  afterEach(destroyEditors);

  it("keeps a trailing space outside the markers — `**compose **` would be literal text", () => {
    const view = makeEditor("compose next", 0);
    select(view, 0, 8); // "compose " incl. the trailing space
    formatCommands.toggleBold(view);
    expect(text(view)).toBe("**compose** next");
    // The re-selection covers just the wrapped core.
    expect([view.state.selection.main.from, view.state.selection.main.to]).toEqual([2, 9]);
  });

  it("keeps a leading space outside the markers too", () => {
    const view = makeEditor("say compose", 0);
    select(view, 3, 11); // " compose" incl. the leading space
    formatCommands.toggleItalic(view);
    expect(text(view)).toBe("say *compose*");
  });

  it("does nothing for an all-whitespace selection", () => {
    const view = makeEditor("a   b", 0);
    select(view, 1, 4);
    formatCommands.toggleBold(view);
    expect(text(view)).toBe("a   b");
  });

  it("code spans wrap verbatim — backticks have no flanking rule", () => {
    const view = makeEditor("run cmd", 0);
    select(view, 4, 7);
    // Include no spaces here, but prove the code path is untrimmed by selecting
    // with an edge space and expecting it INSIDE the backticks.
    const spaced = makeEditor("run cmd ", 0);
    select(spaced, 4, 8); // "cmd " incl. trailing space
    formatCommands.toggleInlineCode(spaced);
    expect(text(spaced)).toBe("run `cmd `");
    void view;
  });
});

describe("formatCommands — code spans with backtick content (CommonMark fences)", () => {
  afterEach(destroyEditors);

  it("sizes the fence past the longest inner backtick run", () => {
    const view = makeEditor("use a`b here", 0);
    select(view, 4, 7); // a`b
    formatCommands.toggleInlineCode(view);
    // `a`b` would be broken source — the fence must be `` … ``.
    expect(text(view)).toBe("use ``a`b`` here");
  });

  it("pads content that starts or ends with a backtick", () => {
    const view = makeEditor("x `cmd x", 0);
    select(view, 2, 6); // `cmd
    formatCommands.toggleInlineCode(view);
    expect(text(view)).toBe("x `` `cmd `` x");
  });

  it("unwraps a long-fenced padded span back to the original text", () => {
    const view = makeEditor("`` `cmd `` done", 3);
    formatCommands.toggleInlineCode(view);
    expect(text(view)).toBe("`cmd done");
  });
});


describe("below the fold — positions the viewport-driven parse never reached", () => {
  afterEach(destroyEditors);

  /** Enough prose that the opening frame's parse stops well short of `tail`. */
  function farDown(tail: string): string {
    const filler = Array.from({ length: 400 }, (_, i) => `paragraph line ${i}`).join("\n\n");
    return `${filler}\n\n${tail}`;
  }

  it("toggles off bold the parser has not reached yet", () => {
    const doc = farDown("**hello**");
    const view = makeEditor(doc, doc.length - 4); // inside "hello"
    formatCommands.toggleBold(view);
    expect(text(view)).toBe(farDown("hello"));
  });
});
