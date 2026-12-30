// @vitest-environment jsdom
/** HTML put in a note: where it goes, and what it is written as. */
import type { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";

import { resolveImageSrcFacet } from "../core/hostFacets";
import { htmlExtension } from "../extensions";
import { marked, mount, press, type, unmount } from "../lineKeys/drive";
import { htmlProblem, sanitizedHtml } from "./htmlText";
import { htmlToPut, putHtml } from "./putHtml";

let view: EditorView | null = null;
afterEach(() => {
  if (view) unmount(view);
  view = null;
});
const open = (doc: string, more: Parameters<typeof mount>[1] = []) => (view = mount(doc, [htmlExtension, ...more]));
const drawn = (from: EditorView) => [...from.dom.querySelectorAll(".cm-html-block")].map((block) => [...block.children].filter((child) => !child.matches(".cm-html-edit")).map((child) => child.outerHTML).join(""));

const DETAILS = "<details>\n<summary>S</summary>\nText\n</details>";

describe("HTML put in at the caret", () => {
  it.each([
    ["on an empty note", "‸", DETAILS, `${DETAILS}‸`],
    ["under the line of the caret", "a‸b\nc", "<p>x</p>", "ab\n\n<p>x</p>‸\n\nc"],
    ["with no empty line in it", "‸", "<div>\n\na\n \nb</div>\n", "<div>\na\nb</div>‸"],
    ["with the empty lines of a <pre>", "‸", "<pre>a\n\n\nb</pre>\n\n<p>c</p>", "<div>\n<pre>a&#10;&#10;\nb</pre>\n<p>c</p>\n</div>‸"],
    ["words alone", "‸", "Hello <b>you</b>", "<div>\nHello <b>you</b>\n</div>‸"],
    ["lines of Windows", "‸", "<p>a\r\nb</p>", "<p>a\nb</p>‸"],
  ])("%s", (_name, before, html, after) => {
    expect(putHtml(open(before), html)).toBe(true);
    expect(marked(view!)).toBe(after);
    expect(drawn(view!)).toHaveLength(1);
  });

  it.each([
    ["", "empty"],
    ["<script>alert(1)</script>", "empty"],
    ["<b>a", "unclosed"],
    ["<div><p>a</p>", "unclosed"],
    ["a <!-- b", "unclosed"],
    [`<p>${"a".repeat(100_000)}</p>`, "long"],
    ["<div><p>a</p></div>", null],
    ["<img src='a.png'>", null],
  ])("says what is wrong with %.40s", (html, problem) => {
    expect(htmlProblem(html)).toBe(problem);
    expect(putHtml(open("a‸"), html)).toBe(problem === null);
  });
});

describe("HTML changed", () => {
  it.each([
    ["on its lines", "a\n\n<p>x\ny</p>‸\n\nb", "<p>z</p>", "a\n\n<p>z</p>‸\n\nb"],
    ["in a quote", "> <p>x\n> y</p>‸", "<p>1\n2</p>", "> <p>1\n> 2</p>‸"],
    ["in an item", "- a\n\n  <p>x\n  y</p>‸", "<p>1\n 2</p>", "- a\n\n  <p>1\n   2</p>‸"],
    ["behind a marker, on that line", "- <p>x</p>‸", "<p>1\n2</p>", "- <p>1 2</p>‸"],
  ])("%s", (_name, before, html, after) => {
    open(before);
    view!.contentDOM.querySelector(".cm-html-block")!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    expect(putHtml(view!, html, htmlToPut(view!.state))).toBe(true);
    expect(marked(view!)).toBe(after);
    expect(drawn(view!)).toHaveLength(1);
  });

  it("gives back the HTML with no marks of the quote", () => {
    open("> <p>x\n> y</p>‸");
    view!.dispatch({ selection: { anchor: 0, head: view!.state.doc.length } });
    expect(htmlToPut(view!.state).html).toBe("<p>x\ny</p>");
  });
});

describe("HTML over several lines", () => {
  it("is drawn, and its text shows with the caret in it", () => {
    open(`‸a\n\n${DETAILS}\n\nb`);
    expect(drawn(view!)).toEqual(["<details>\n<summary>S</summary>\nText\n</details>"]);
    view!.dispatch({ selection: { anchor: 8 } });
    expect(drawn(view!)).toEqual([]);
  });

  it.each([
    ["with a tag left open by an empty line", "‸a\n\n<details>\n<summary>S</summary>\n\nb\n\n</details>"],
    ["with only a comment", "‸a\n\n<!-- b\nc -->"],
    ["behind the marker of an item", "‸a\n\n- <p>x\n  y</p>"],
  ])("stays as text %s", (_name, note) => expect(drawn(open(note))).toEqual([]));

  it("takes no script, no style of the page and no field, and finds its pictures as the note does", () => {
    open('‸a\n\n<div class="cm-line" id="x" data-row="1">\n<script>1</script><input><img src="p.png" onerror="1"><a href="javascript:1">b</a>\n</div>', [{ name: "t", version: "1.0.0", extensions: [resolveImageSrcFacet.of((src) => `asset:${src}`)] }]);
    expect(drawn(view!)).toEqual(['<div>\n<img src="asset:p.png"><a>b</a>\n</div>']);
  });

  it("does not take in what is typed under it", () => {
    open(`${DETAILS}‸`);
    type(view!, "x");
    expect(marked(view!)).toBe(`${DETAILS}\n\nx‸`);
  });

  it("does not take in the text under it with the empty line between them", () => {
    open(`${DETAILS}\n\n‸b`);
    press(view!, "Backspace");
    expect(view!.state.doc.toString()).toBe(`${DETAILS}\n\nb`);
  });
});

describe("clean HTML", () => {
  it.each([
    ["link of a drawing", '<svg><a xlink:href="https://e.example/"><text>go</text></a></svg>', /href/],
    ["link of a formula", '<math><mtext href="https://e.example/">go</mtext></math>', /href/],
    ["picture over the app", '<img src="a.png" style="position:fixed;inset:0">', /position/],
    ["words over the page", '<b style="transform:scale(9);margin:-9em;color:red">a</b>', /transform|-9/],
  ])("has no %s", (_what, html, unwanted) => {
    expect(sanitizedHtml(html)).not.toMatch(unwanted);
  });
});

describe("HTML behind the marker of an item", () => {
  it("keeps the spaces of code", () => {
    const note = open("- <pre>x</pre>‸");
    expect(putHtml(note, "<pre>def f():\n    return 1</pre>", { from: 2, to: 14 })).toBe(true);
    expect(note.state.doc.toString()).toBe("- <pre>def f():&#10;    return 1</pre>");
  });
});
