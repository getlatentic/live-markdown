// @vitest-environment jsdom
/** Formulas put in, picked and changed, with no `$` typed. */
import { history, undo } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";

import { mathExtension } from "../extensions";
import { marked, mount, unmount } from "../lineKeys/drive";
import { formulaAt, formulaToPut, putFormula } from "./formula";

let view: EditorView | null = null;
const open = (note: string): EditorView => (view = mount(note, [mathExtension, { name: "history", version: "1.0.0", extensions: [history()] }]));
afterEach(() => {
  if (view) unmount(view);
  view = null;
});

const inText = (tex: string) => ({ tex, ownLine: false });
const onLine = (tex: string) => ({ tex, ownLine: true });

describe("a formula in the text", () => {
  it.each([
    ["between words", "a ‸ b", "x^2", "a $x^2$‸ b"],
    ["on an empty line", "a\n\n‸", "x", "a\n\n$x$‸"],
    ["behind a marker", "- ‸", "x", "- $x$‸"],
    ["in bold", "**a ‸ b**", "x", "**a $x$‸ b**"],
    // A `$` right in front of a digit is money.
    ["in front of a digit", "‸5", "x", "$x$ ‸5"],
    ["behind a formula", "$a$‸", "x", "$a$ $x$‸"],
    ["in front of a formula", "‸$a$", "x", "$x$ ‸$a$"],
    ["behind a price", "costs $5 or ‸", "x", "costs $5 or $x$‸"],
    ["behind a price, with no space", "costs $5‸", "x", "costs $5 $x$‸"],
    ["behind a backslash", "a\\‸", "x", "a\\ $x$‸"],
    ["at the end of a drawn formula", "$$\na\n$$‸", "x", "$$\na\n$$\n$x$‸"],
    ["above a table", "‸\n| a | b |\n| - | - |", "x", "$x$‸\n\n| a | b |\n| - | - |"],
  ])("goes in %s", (_where, before, tex, after) => {
    expect(putFormula(open(before), inText(tex))).toBe(true);
    expect(marked(view!)).toBe(after);
  });

  it("is on one line without a comment right behind a line's end", () => {
    putFormula(open("‸"), inText("a \\\\% first\nb"));
    expect(marked(view!)).toBe("$a \\\\ b$‸");
  });

  it("is on one line, without its comments", () => {
    putFormula(open("‸"), inText("a % first\n+ 5\\%\n"));
    expect(marked(view!)).toBe("$a + 5\\%$‸");
  });

  it.each([
    ["with nothing in it", "a ‸", "  "],
    ["with a `$` in it", "a ‸", "\\text{\\$5}"],
    ["in code", "```\na‸\n```", "x"],
    ["in code in the text", "`a‸b`", "x"],
  ])("does not go in %s, and the note is as it was", (_what, before, tex) => {
    expect(putFormula(open(before), inText(tex))).toBe(false);
    expect(marked(view!)).toBe(before);
  });
});

describe("a formula on its own line", () => {
  it.each([
    ["an empty note", "‸", "$$\nx\n$$‸"],
    ["text", "a ‸b", "a b\n\n$$\nx\n$$‸"],
    ["text with text under it", "a‸\nb", "a\n\n$$\nx\n$$‸\n\nb"],
    ["the start of another", "‸$$\na\n$$", "$$\na\n$$\n\n$$\nx\n$$‸"],
    ["the end of a table", "| a |\n| - |\n| b |‸", "| a |\n| - |\n| b |\n\n$$\nx\n$$‸"],
    ["code", "```\na‸\n```", "```\na\n```\n\n$$\nx\n$$‸"],
    // Another line of `$$` would close the one above.
    ["a `$$` that nothing closes", "$$\na\n\n‸", "$$\na\n\n$$x$$‸"],
  ])("goes under %s", (_where, before, after) => {
    expect(putFormula(open(before), onLine("x"))).toBe(true);
    expect(marked(view!)).toBe(after);
  });

  it("keeps its lines, and none that are empty", () => {
    putFormula(open("‸"), onLine("\\begin{aligned}\na &= b \\\\\n\nc &= d\n\\end{aligned}\n"));
    expect(marked(view!)).toBe("$$\n\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned}\n$$‸");
  });

  it.each(["```", "~~~", "``` a"])("goes on one line where its line `%s` would start code", (fence) => {
    expect(putFormula(open("a‸\n\nb"), onLine(`x\n${fence}\ny`))).toBe(true);
    expect(marked(view!)).toBe(`a\n\n$$x ${fence} y$$‸\n\nb`);
    expect(formulaAt(view!.state, 3, view!.state.selection.main.head)?.tex).toBe(`x ${fence} y`);
  });

  it("changes to one line too", () => {
    const { from, to } = open("a\n\n«$$\nx\n$$»\n\nb").state.selection.main;
    expect(putFormula(view!, onLine("x\n```\ny"), { from, to })).toBe(true);
    expect(marked(view!)).toBe("a\n\n$$x ``` y$$‸\n\nb");
  });

  it("does not go in with a line that would end it", () => {
    expect(putFormula(open("a‸"), onLine("x\n$$\ny"))).toBe(false);
    expect(marked(view!)).toBe("a‸");
  });
});

describe("changing a formula", () => {
  it.each([
    ["in the text", "a «$x$» b", inText("y"), "a $y$‸ b"],
    ["on its own line", "a\n\n«$$\nx\n$$»\n\nb", onLine("y"), "a\n\n$$\ny\n$$‸\n\nb"],
    ["written on one line", "«$$x$$»", onLine("y"), "$$\ny\n$$‸"],
    ["in an item", "- a\n\n«  $$\n  x\n  $$»", onLine("y"), "- a\n\n  $$\n  y\n  $$‸"],
    ["from its own line to the text", "«$$\nx\n$$»", inText("x"), "$x$‸"],
    ["from the text to its own line", "a «$x$»\n\nb", onLine("x"), "a \n\n$$\nx\n$$‸\n\nb"],
    ["alone, to its own line", "«$x$»", onLine("x"), "$$\nx\n$$‸"],
  ])("%s", (_what, before, text, after) => {
    const { from, to } = open(before).state.selection.main;
    expect(formulaAt(view!.state, from, to)).not.toBeNull();
    expect(putFormula(view!, text, { from, to })).toBe(true);
    expect(marked(view!)).toBe(after);
    undo(view!);
    expect(view!.state.doc.toString()).toBe(before.replace(/[«»]/g, ""));
  });
});

describe("what a formula starts from", () => {
  it.each([
    ["nothing, at a caret", "a ‸b", { tex: "", ownLine: false, from: 2, to: 2 }],
    ["the formula selected", "a «$x$»", { tex: "x", ownLine: false, from: 2, to: 5 }],
    ["the words selected", "a « x^2 »b", { tex: "x^2", ownLine: false, from: 3, to: 6 }],
    ["nothing, over styled words", "«a **b**»", { tex: "", ownLine: false, from: 7, to: 7 }],
    ["nothing, over two lines", "«a\nb»", { tex: "", ownLine: false, from: 3, to: 3 }],
  ])("is %s", (_what, note, expected) => {
    expect(formulaToPut(open(note).state)).toMatchObject(expected);
  });
});
