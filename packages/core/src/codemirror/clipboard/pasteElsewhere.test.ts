// @vitest-environment jsdom
/** Several lines copied from one place and pasted in another: `«»` is what is
 *  copied, `‸` where it goes. */
import type { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { excerpt } from "../inline/excerpt";
import { marked, mount, paste, unmount } from "../lineKeys/drive";
import { copiedFrom } from "./copiedFrom";

function pasted(source: string, target: string): string {
  const copy = mount(source);
  const { from, to } = copy.state.selection.main;
  const copied = { text: excerpt(copy.state, from, to), from: copiedFrom(copy.state, from, to) };
  unmount(copy);
  const view = mount(target);
  paste(view, copied);
  const after = marked(view);
  unmount(view);
  return after;
}

const DEEP = "- aa\n  - bb\n    - «cc\n      - dd\n    - ee»";

it.each([
  ["a deep item in an empty note", DEEP, "‸", "- cc\n  - dd\n- ee‸"],
  ["a deep item under a paragraph", DEEP, "Intro.\n\n‸", "Intro.\n\n- cc\n  - dd\n- ee‸"],
  ["deep whole lines under a paragraph", "- aa\n  - bb\n«    - cc\n      - dd\n»    - ee", "Intro.\n\n‸", "Intro.\n\n- cc\n  - dd\n‸"],
  ["a deep item in an item", DEEP, "- ‸", "- cc\n  - dd\n- ee‸"],
  ["a line break of a list in a sentence", "- aa«\n»- bb", "cc‸", "cc\n‸"],
  ["the end of an item in a sentence", "- a«a\n»- bb", "cc ‸dd", "cc a\n‸dd"],
  ["an item's further lines in a sentence", "- x\n\n  «para\n  more»", "say ‸now", "say para\nmore‸now"],
  ["part of a quote in a sentence", "> a«a\n> b»", "word‸", "worda\n> b‸"],
  ["a quote in a sentence", "> «a\n> b»", "say ‸now", "say a\n> b‸now"],
  ["a quote in an empty note", "> «a\n> b»", "‸", "> a\n> b‸"],
  ["a nested item under its own text", "- x\n\n  «more\n  - cc»", "- ‸", "- more\n  - cc‸"],
  ["numbers in a numbered list", "1. «aa\n2. bb»", "1. x\n2. ‸\n3. z", "1. x\n2. aa\n3. bb‸\n4. z"],
  ["bold whole lines", "«- **aa** bb\n»- cc", "‸", "- **aa** bb\n‸"],
  ["the end of a heading's text", "# He«ad\n\ntext»", "‸", "ad\n\ntext‸"],
  ["a line of a quote from its middle", "> one «two\n> three»", "‸", "two\n> three‸"],
  ["the end of an item's text", "- a«a\n\nbody»", "‸", "a\n\nbody‸"],
  ["lines of text over a whole item", "«aa\nbb»", "«- x»\n- y", "- aa\n  bb‸\n- y"],
  ["lines of text over a heading's start", "«aa\nbb»", "«# He»ad", "# aa\nbb‸ad"],
  ["a list above a quote's line without its mark", "«- aa\n- bb»", "> cc‸\ndd", "> ccaa\n> - bb‸\n>\n> dd"],
  ["a numbered list in one written with one number", "«1. aa\n2. bb\n»", "1. x\n‸1. y\n1. z", "1. x\n1. aa\n1. bb\n‸1. y\n1. z"],
  ["items in an open code block", "- «aa\n- bb»", "```\ncc\n‸", "```\ncc\naa\n- bb‸"],
  ["an item's text and its line break in front of an item", "- «aa\n»- bb", "- aa\n- ‸bb", "- aa\n- aa\n- ‸bb"],
  ["a nested item's text and its line break", "- aa\n  - «bb\n»  - cc", "- aa\n  - ‸cc", "- aa\n  - bb\n  - ‸cc"],
  ["a number's text and its line break", "1. «aa\n»2. bb", "1. ‸cc\n2. dd", "1. aa\n2. ‸cc\n3. dd"],
  ["a heading's text and its line break", "# «aa\n»bb", "# ‸cc\nbb", "# aa\n# ‸cc\nbb"],
  ["an item's text and its line break in front of a heading in an item", "- «aa\n»- bb", "- ‸## hh", "- aa\n- ‸## hh"],
  ["an item's text and its line break in front of a space", "- «aa\n»- bb", "- ‸ cc", "- aa\n- ‸ cc"],
  ["a quoted line in front of a table", "> «aa\n»> bb", "‸| h | i |\n| - | - |", "> aa‸\n\n| h | i |\n| - | - |"],
  ["an item in front of a table", "«- aa\n»- bb", "‸| h | i |\n| - | - |", "- aa‸\n\n| h | i |\n| - | - |"],
  ["an indented paragraph", "- aa\n\n«  bb cc\n  dd» ee", "x\n\n‸", "x\n\n  bb cc\n  dd‸"],
  ["lines in front of a table", "«aa bb\ncc dd»", "‸| h | i |\n| - | - |\n| j | k |", "aa bb\ncc dd‸\n| h | i |\n| - | - |\n| j | k |"],
  ["a quote from behind a line without its marker", "> aa\nbb«\n\n> cc\ndd»", "> e‸e\nff", "> e\n>\n> cc\n> dd‸e\nff"],
  ["an item of a quote", "> - aa\n«>   - cc\n»> dd", "‸", ">   - cc\n‸"],
])("pastes %s", (_name, source, target, after) => {
  expect(pasted(source, target)).toBe(after);
});

it.each([
  ["- «say» some", "aa\nbb", "- aa\n  bb‸ some"],
  ["- «say» some", "- aa\n- bb", "- aa\n- bb‸ some"],
  ["1. ‸\n2. yy", "\n\n1. aa\n1. bb", "1. aa\n2. bb‸\n3. yy"],
  ["- ‸", "\n- aa", "- aa‸"],
  ["1. «say» some", "aa\nbb", "1. aa\n   bb‸ some"],
  ["> «say» some", "aa\nbb", "> aa\n> bb‸ some"],
  ["# «say» some", "aa\nbb", "# aa\nbb‸ some"],
])("takes the text as the line's own: %s", (target, text, after) => {
  const view = mount(target);
  paste(view, { text });
  expect(marked(view)).toBe(after);
  unmount(view);
});

it.each(["- aa\n\n      bb\n«      cc\n\n- d»d", "- aa\n«\n      bb\n»      cc\n\n- dd", "- x\n\n  ```\n  «bb\n  cc»", "> «aa\n> ```\n> bb»\n> ```", "- «x\n\n  ```\n  bb\n  cc»"])("changes nothing over itself: %s", (source) => {
  const view = mount(source);
  const { from, to } = view.state.selection.main;
  paste(view, { text: excerpt(view.state, from, to), from: copiedFrom(view.state, from, to) });
  expect(view.state.doc.toString()).toBe(source.replace(/[«»]/g, ""));
  unmount(view);
});

it.each(["- x\n\n  ```\n  «bb\n  cc»", "3. «aa\n4. bb\n\n1. cc\n2. »dd\n3. ee", "> aa\n«\n> bb\n> cc» dd", "- aa\n\n      bb\n«      cc\n\n- d»d", "## hh\n«\n    aa\n    bb» cc", "> - «cc» dd", "«**aa** bb»"])("puts back what was cut: %s", (source) => {
  const view = mount(source);
  const { from, to } = view.state.selection.main;
  const copied = { text: excerpt(view.state, from, to), from: copiedFrom(view.state, from, to) };
  view.dispatch(view.state.replaceSelection(""), { userEvent: "delete.cut" });
  paste(view, copied);
  expect(view.state.doc.toString()).toBe(source.replace(/[«»]/g, ""));
  unmount(view);
});

it.each(["‸", "> ‸", "- ‸", "aa‸bb", "«aa»"])("reads the line endings of Windows at %s", (target) => {
  const pastedAs = (text: string) => {
    const view = mount(target);
    paste(view, { text, from: "line" });
    const after = marked(view);
    unmount(view);
    return after;
  };
  expect(pastedAs("- aa\r\n  - bb\r\n")).toBe(pastedAs("- aa\n  - bb\n"));
});

describe("the last cut", () => {
  const SOURCE = "aa\n\n3. «bb\n4. cc\n\n1. dd\n2. »ee\n3. ff\n\ngg";
  const NOTE = SOURCE.replace(/[«»]/g, "");
  const cutAndPaste = (between: (view: EditorView) => void): string => {
    const view = mount(SOURCE);
    const { from, to } = view.state.selection.main;
    const copied = { text: excerpt(view.state, from, to), from: copiedFrom(view.state, from, to) };
    view.dispatch(view.state.replaceSelection(""), { userEvent: "delete.cut" });
    between(view);
    paste(view, copied);
    const after = view.state.doc.toString();
    unmount(view);
    return after;
  };

  it("goes back after an edit elsewhere", () => {
    expect(cutAndPaste((view) => view.dispatch({ changes: { from: 0, insert: "x" } }))).toBe(`x${NOTE}`);
    expect(cutAndPaste((view) => view.dispatch({ changes: { from: view.state.doc.length, insert: "x" } }))).toBe(`${NOTE}x`);
  });

  it("goes back after edits elsewhere around one beside it that is undone", () => {
    const end = (view: EditorView) => view.dispatch({ changes: { from: view.state.doc.length, insert: "x" } });
    const at = SOURCE.indexOf("«");
    const typed = cutAndPaste((view) => {
      end(view);
      view.dispatch({ changes: { from: at, insert: "x" } });
      view.dispatch({ changes: { from: at, to: at + 1 } });
      end(view);
    });
    expect(typed).toBe(`${NOTE}xx`);
  });

  it("goes back after an edit beside it that is taken back", () => {
    const at = SOURCE.indexOf("«");
    const typed = cutAndPaste((view) => {
      view.dispatch({ changes: { from: at, insert: "x" } });
      view.dispatch({ changes: { from: at, to: at + 1 } });
    });
    expect(typed).toBe(NOTE);
  });
});
