// @vitest-environment jsdom
/**
 * CodeMirror refuses a decoration from a plugin that replaces a line break,
 * and throws while the view is created. Any construct Lezer lets span two
 * lines must therefore open, and stay editable at both ends of the note.
 */
import { afterEach, describe, expect, it } from "vitest";

import { caret, destroyEditors, makeFullEditor, text } from "./editorTestHarness";

const TWO_LINE_SHAPES = [
  // links and their URL / title
  "[a\nb](u)",
  "[a](\nu)",
  '[a](u "t\nt")',
  "[a](u 't\nt')",
  "[a](u (t\nt))",
  "[a](<u\nv>)",
  "[a][r\nef]\n\n[r ef]: u",
  '[a]\n\n[a]: u "t\nt"',
  "[a]: <\nd>\n",
  "a <https://x\ny> b",
  // images
  "![a\nb](u)",
  "![a](\nu)",
  '![a](u "t\nt")',
  '![a](u\n"t")',
  "![a](<u\nv>)",
  "x ![a\nb](u) y",
  "> ![a\n> b](u)",
  "- ![a\n  b](u)",
  "![a][r\nef]\n\n[r ef]: u",
  // inline HTML
  "x <\nb> y\n",
  "<\nb>",
  "<span\nclass=x>t</span>",
  "<a\nhref=u>t</a>",
  "x <!--\nc--> y",
  "a <?\nx?> b",
  // emphasis, code, strikethrough
  "*a\nb*",
  "**a\nb**",
  "~~a\nb~~",
  "`a\nb`",
  "``a\nb``",
  // scanned constructs
  "$a\nb$",
  "$$a\nb$$",
  "[[a\nb]]",
  "==a\nb==",
  "[^a\nb]",
  "x[^1\n]\n\n[^1]: n",
];

describe("a construct that spans two lines", () => {
  afterEach(destroyEditors);

  for (const doc of TWO_LINE_SHAPES) {
    for (const at of [0, doc.length]) {
      it(`${JSON.stringify(doc)} opens and takes a key at ${at}`, () => {
        const view = makeFullEditor(doc, at);
        view.dispatch(view.state.replaceSelection("z"));
        expect(text(view)).toBe(doc.slice(0, at) + "z" + doc.slice(at));
        expect(caret(view)).toBe(at + 1);
      });
    }
  }

  it("keeps a two-line link title hidden", () => {
    const view = makeFullEditor('see [a](u "t1\nt2") end', 0);
    expect(view.contentDOM.textContent).not.toContain("t1");
    expect(view.contentDOM.textContent).not.toContain("t2");
    expect(view.contentDOM.textContent).toContain("see a");
  });

  it("lets the caret stop on the line break inside a hidden title", () => {
    const doc = '[a](u "t1\nt2")';
    const view = makeFullEditor(doc, 0);
    const lineBreak = doc.indexOf("\n");
    view.dispatch({ selection: { anchor: lineBreak + 1 } });
    view.dispatch(view.state.replaceSelection("z"));
    expect(text(view)).toBe(doc.slice(0, lineBreak + 1) + "z" + doc.slice(lineBreak + 1));
  });
});
