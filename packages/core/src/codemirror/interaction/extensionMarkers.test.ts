// @vitest-environment jsdom
import { EditorSelection } from "@codemirror/state";
import { afterEach, describe, expect, it } from "vitest";

import { cursorVisibleCharLeft, cursorVisibleCharRight, selectVisibleCharRight } from "./cursorModel";
import { visibleBackspace, visibleDeleteForward } from "./deleteNormalizer";
import { caret, destroyEditors, makeFullEditor, text } from "../core/editorTestHarness";

/** The extension modules hide their markers with ranges they register on
 *  CodeMirror's `atomicRanges` facet, not in the painter's set. Caret steps
 *  and deletes must treat them as the painter's `**` is treated. */
const CONSTRUCTS = [
  { name: "a wikilink", doc: "x [[Note]] y", open: "[[", close: "]]" },
  { name: "a highlight", doc: "x ==hi== y", open: "==", close: "==" },
];

describe("caret steps and deletes skip the extension modules' hidden markers", () => {
  afterEach(destroyEditors);

  for (const c of CONSTRUCTS) {
    const openFrom = c.doc.indexOf(c.open);
    const closeTo = c.doc.indexOf(c.close, openFrom + c.open.length) + c.close.length;
    const contentTo = closeTo - c.close.length;

    it(`ArrowLeft from after ${c.name} lands before its last visible character`, () => {
      const view = makeFullEditor(c.doc, closeTo);
      cursorVisibleCharLeft(view);
      expect(caret(view)).toBe(contentTo - 1);
    });

    it(`ArrowRight from before ${c.name} lands after its first visible character`, () => {
      const view = makeFullEditor(c.doc, openFrom);
      cursorVisibleCharRight(view);
      expect(caret(view)).toBe(openFrom + c.open.length + 1);
    });

    it(`Shift-ArrowRight from before ${c.name} selects its first visible character`, () => {
      const view = makeFullEditor(c.doc, openFrom);
      selectVisibleCharRight(view);
      const { from, to } = view.state.selection.main;
      expect([from, to]).toEqual([openFrom, openFrom + c.open.length + 1]);
    });

    it(`Backspace after ${c.name} deletes its last visible character, not a marker`, () => {
      const view = makeFullEditor(c.doc, closeTo);
      visibleBackspace(view);
      expect(text(view)).toBe(c.doc.slice(0, contentTo - 1) + c.doc.slice(contentTo));
    });

    it(`Delete before ${c.name} deletes its first visible character, not a marker`, () => {
      const view = makeFullEditor(c.doc, openFrom);
      visibleDeleteForward(view);
      const first = openFrom + c.open.length;
      expect(text(view)).toBe(c.doc.slice(0, first) + c.doc.slice(first + 1));
    });
  }

  /** A block formula or diagram is drawn content spanning lines. A delete
   *  beside it removes it whole or leaves it whole; it never joins lines
   *  inside its hidden source. */
  const BLOCKS = [
    { name: "a block formula", block: "$$\nx\n$$" },
    { name: "a mermaid diagram", block: "```mermaid\ngraph TD\n```" },
  ];
  for (const b of BLOCKS) {
    it(`Backspace at the end of a note that ends in ${b.name} deletes the block whole`, () => {
      const doc = `para\n\n${b.block}`;
      const view = makeFullEditor(doc, doc.length);
      visibleBackspace(view);
      expect(text(view)).toBe("para\n\n");
    });

    it(`Delete at the start of a note that opens with ${b.name} deletes the block whole`, () => {
      const doc = `${b.block}\n\npara`;
      const view = makeFullEditor(doc, 0);
      visibleDeleteForward(view);
      expect(text(view)).toBe("\n\npara");
    });
  }

  it("Backspace after inline math deletes the formula, which is the character shown there", () => {
    const doc = "a $x+y$ b";
    const view = makeFullEditor(doc, doc.indexOf(" b"));
    visibleBackspace(view);
    expect(text(view)).toBe("a  b");
  });

  it("Delete before inline math deletes the formula", () => {
    const doc = "a $x+y$ b";
    const view = makeFullEditor(doc, 2);
    visibleDeleteForward(view);
    expect(text(view)).toBe("a  b");
  });

  it("Backspace after an inline image deletes the image", () => {
    const doc = "a ![cat](cat.png) b";
    const view = makeFullEditor(doc, doc.indexOf(" b"));
    visibleBackspace(view);
    expect(text(view)).toBe("a  b");
  });

  it("Backspace after an inline HTML image deletes the image, as after a Markdown one", () => {
    const doc = 'x <img src="a.png"> y';
    const view = makeFullEditor(doc, doc.indexOf(" y"));
    visibleBackspace(view);
    expect(text(view)).toBe("x  y");
  });

  it("Delete before an inline HTML image deletes the image", () => {
    const doc = 'x <img src="a.png"> y';
    const view = makeFullEditor(doc, 2);
    visibleDeleteForward(view);
    expect(text(view)).toBe("x  y");
  });

  it("Backspace after a one-line HTML block deletes the block, and joins no lines", () => {
    const doc = "a\n<div>hi</div>";
    const view = makeFullEditor(doc, doc.length);
    visibleBackspace(view);
    expect(text(view)).toBe("a\n");
  });

  it("ArrowLeft from after inline math steps over the whole formula, and no further", () => {
    const doc = "a $x+y$ b";
    const view = makeFullEditor(doc, doc.indexOf(" b"));
    cursorVisibleCharLeft(view);
    expect(caret(view)).toBe(2);
  });

  it("ArrowRight from before inline math steps over the whole formula, and no further", () => {
    const doc = "a $x+y$ b";
    const view = makeFullEditor(doc, 2);
    cursorVisibleCharRight(view);
    expect(caret(view)).toBe(doc.indexOf(" b"));
  });

  // Drawn content inside hidden markers is stepped as a letter there is: in
  // `a **y** b` ArrowLeft from after `**` stops before `y` and ArrowRight
  // from before `**` stops after it, both inside the markers.
  it.each([
    ["bold", "a **$x$** b", "$x$"],
    ["a highlight", "a ==$x$== b", "$x$"],
    ["bold", "a **![i](p)** b", "![i](p)"],
  ])("ArrowLeft from after %s markers passes only the drawn content inside: %j", (_wrap, doc, content) => {
    const view = makeFullEditor(doc, doc.indexOf(" b"));
    cursorVisibleCharLeft(view);
    expect(caret(view)).toBe(doc.indexOf(content));
  });

  it.each([
    ["bold", "a **$x$** b", "$x$"],
    ["a highlight", "a ==$x$== b", "$x$"],
    ["bold", "a **![i](p)** b", "![i](p)"],
  ])("ArrowRight from before %s markers passes only the drawn content inside: %j", (_wrap, doc, content) => {
    const view = makeFullEditor(doc, 2);
    cursorVisibleCharRight(view);
    expect(caret(view)).toBe(doc.indexOf(content) + content.length);
  });

  it("a caret is never left strictly inside a hidden marker by ArrowLeft", () => {
    const doc = "x [[Note]] ==hi== y";
    const view = makeFullEditor(doc, doc.length);
    const stops: number[] = [];
    for (let i = 0; i < doc.length; i += 1) {
      cursorVisibleCharLeft(view);
      stops.push(caret(view));
      view.dispatch({ selection: EditorSelection.cursor(caret(view)) });
    }
    const inside = (p: number) => [3, 9, 12, 16].includes(p);
    expect(stops.filter(inside)).toEqual([]);
  });
});
