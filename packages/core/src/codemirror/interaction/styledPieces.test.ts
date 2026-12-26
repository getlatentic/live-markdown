// @vitest-environment jsdom
/** Text put into styled text, and styled text beside what a style cannot
 *  stand in: a wikilink's target, a formula, a footnote, code. */

import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { footnoteExtension, highlightExtension, mathExtension, wikilinkExtension } from "../extensions";
import { formatCommands } from "../format/formatCommands";
import { excerpt } from "../inline/excerpt";
import { marked, mount, paste, press, type, unmount } from "../lineKeys/drive";
import { seen } from "../seen/seen";

const MODULES = [highlightExtension, footnoteExtension, wikilinkExtension, mathExtension];

function after(before: string, act: (view: EditorView) => void): string {
  const view = mount(before, MODULES);
  try {
    act(view);
    return marked(view);
  } finally {
    unmount(view);
  }
}

const pasted = (text: string) => (view: EditorView) => paste(view, { text });
const typed = (text: string) => (view: EditorView) => type(view, text);

describe("markdown put in place of a selection stays markdown", () => {
  it.each([
    ["say «this» now", "[t](http://u.v)", "say [t](http://u.v)‸ now"],
    ["say «this» now\n\n[r]: u", "[t][r]", "say [t][r]‸ now\n\n[r]: u"],
    ["> say «this» now", "[t](u)", "> say [t](u)‸ now"],
    ["**a «b» c**", "x &amp; [y](z) w", "**a x &amp; [y](z) w‸ c**"],
    ["**a«b»c**", "**x**", "**ax‸c**"],
    ["**a«b»c**", "*x*", "**a*x*‸c**"],
    ["`a«b»c`", "**x**", "`a**x**‸c`"],
    ["a «b» c", "![i](u.png)", "a ![i](u.png)‸ c"],
    ["a <b c=\"«d»\">t</b>", "**q**", "a <b c=\"**q**‸\">t</b>"],
    ["a <!-- x «y» --> b", "**q**", "a <!-- x **q**‸ --> b"],
    ["**a.«b»c**", "x\n\ny", "**a**.x\n\ny‸**c**"],
    ["**a«b».c**", "x\n\ny", "**a**x\n\ny‸.**c**"],
    ["**a «b» c**", "one\n\n- [ ] two *x* [n]\n", "**a** one\n\n- [ ] two *x* [n]\n\n‸**c**"],
  ])("%s, %s", (before, text, expected) => {
    expect(after(before, pasted(text))).toBe(expected);
  });

  it("a letter that completes a link makes it one", () => {
    expect(after("see [t](u«x» end", typed(")"))).toBe("see [t](u)‸ end");
  });

  it("a letter that completes a pair makes it one", () => {
    expect(after("see **t«x» end", typed("*"))).toBe("see **t*‸ end");
    expect(after("see *t«x» end", typed("*"))).toBe("see *t*‸ end");
  });
});

describe("a reference", () => {
  const NOTE = "\n\n[^ab]: note";
  it("to a footnote is one thing", () => {
    expect(after(`text[^a«b»] more${NOTE}`, typed("z"))).toBe(`text[^az‸] more${NOTE}`);
    const view = mount(`see[^a«b»] y${NOTE}`, MODULES);
    const { from, to } = view.state.selection.main;
    expect(excerpt(view.state, from, to)).toBe("b");
    unmount(view);
  });

  it("hides the name it gives its address", () => {
    const view = mount("see [text][label] x‸\n\n[label]: u", MODULES);
    expect(seen(view)).toContain("seetextx");
    unmount(view);
  });

  it("keeps its address when its text is typed over", () => {
    expect(after("see [lab«e»l] x\n\n[label]: u", typed("z"))).toBe("see [labz‸l][label] x\n\n[label]: u");
    expect(after("see [‸ab][] x\n\n[ab]: u", typed("z"))).toBe("see z‸[ab][] x\n\n[ab]: u");
    expect(after("see [a‸b] x\n\n[ab]: u", typed("z"))).toBe("see [az‸b][ab] x\n\n[ab]: u");
    expect(after("see [lab‸el][] x\n\n[label]: u", typed("z"))).toBe("see [labz‸el][label] x\n\n[label]: u");
  });
});

describe("an edit across the edge of a wikilink", () => {
  it.each([
    ["see [[No«te]] x» y", "", "see [[Note|No‸]] y"],
    ["see [[No«te]] x» y", "z", "see [[Note|Noz‸]] y"],
    ["se«e [[No»te]] y", "", "se‸[[Note|te]] y"],
    ["see [[N«ot»e]] y", "", "see [[N‸e]] y"],
  ])("still links to the note: %s %j", (before, text, expected) => {
    expect(after(before, text ? typed(text) : (view) => void press(view, "Backspace"))).toBe(expected);
  });
});

describe("a format", () => {
  it.each([
    ["see [[No«te]] x» y", "see [[No«te]] **x»** y"],
    ["a $x«y$ b» c", "a $x«y$ **b»** c"],
    ["a «b $x$ c» d", "a **«b $x$ c»** d"],
    ["a «b [[N]] c» d", "a **«b [[N]] c»** d"],
    ["***ab«cd»ef***", "_**ab**«cd»**ef**_"],
    ["x ***ab«cd»ef*** y", "x _**ab**«cd»**ef**_ y"],
  ])("goes on whole things and comes off letters: %s", (before, expected) => {
    expect(after(before, formatCommands.toggleBold)).toBe(expected);
  });

  it("comes off italic in bold", () => {
    expect(after("***ab«cd»ef***", formatCommands.toggleItalic)).toBe("__*ab*«cd»*ef*__");
  });

  it("goes on and off beside a wikilink", () => {
    expect(after("see [[No«te]] x» y", (view) => [1, 2].forEach(() => formatCommands.toggleBold(view)))).toBe("see [[No«te]] x» y");
  });

  it("code goes on around a wikilink's target and a formula, not on the spaces beside them, and off again", () => {
    const line = "«A [[Note|name]] and $x$ here»";
    const code = "`«A` [[Note|`name`]] `and` $x$ `here»`";
    expect(after(line, formatCommands.toggleInlineCode)).toBe(code);
    expect(after(line, (view) => [1, 2].forEach(() => formatCommands.toggleInlineCode(view)))).toBe(line);
  });

  it("makes code of the text around a footnote", () => {
    expect(after("see «a[^1] c» d\n\n[^1]: n", formatCommands.toggleInlineCode)).toBe("see `«a`[^1] `c»` d\n\n[^1]: n");
  });

  it("writes no marker in a wikilink's target or a formula", () => {
    for (const [before, expected] of [["[[No‸te]] x", "[[Noz‸te]] x"], ["a $x‸y$ b", "a $xz‸y$ b"]]) {
      expect(after(before, (view) => (formatCommands.toggleBold(view), type(view, "z")))).toBe(expected);
    }
  });
});

describe("styled text dragged to where markers are text", () => {
  it.each([
    ["**bo«ld»**\n\n```\ncode\n```", "code", "**bo**\n\n```\nco«ld»de\n```"],
    ["**bo«ld»**\n\na $xx+y$ b", "x+y", "**bo**\n\na $x«ld»x+y$ b"],
    ["**bo«ld»**\n\n<div>\nraaw\n</div>", "aw", "**bo**\n\n<div>\nra«ld»aw\n</div>"],
    ["**bo«ld»**\n\n[[Note]]", "te", "**bo**\n\n[[No«ld»te]]"],
    ["**bo«ld»**\n\n", null, "**bo**\n\n«**ld**»"],
  ])("lands as letters: %s", (before, place, expected) => {
    const act = (view: EditorView) => {
      const { from, to } = view.state.selection.main;
      const doc = view.state.doc.toString();
      const at = place === null ? doc.length : doc.indexOf(place) + (place === "code" ? 2 : 0);
      const changes = view.state.changes([{ from, to }, { from: at, insert: view.state.sliceDoc(from, to) }]);
      view.dispatch({ changes, selection: EditorSelection.single(changes.mapPos(at, -1), changes.mapPos(at, 1)), userEvent: "move.drop" });
    };
    // Where nothing stands, the piece takes its markers along.
    expect(after(before, act).replace("**«ld»**", "«**ld**»")).toBe(expected);
  });
});

it("Enter in a footnote or a formula breaks behind it", () => {
  const enter = (view: EditorView) => void press(view, "Enter");
  expect(after("text[^1‸2] m\n\n[^12]: n", enter)).toBe("text[^12]\n‸m\n\n[^12]: n");
  expect(after("a $x‸y$ b", enter)).toBe("a $xy$\n‸b");
});

describe("in a table", () => {
  it.each([
    ["«text\n\nab | cd\n--|--\nef | g\n\nend»", "**«text**\n\n**ab** | **cd**\n--|--\n**ef** | **g**\n\n**end»**"],
    ["> a | b\n> --|--\n> «c | d»", "> a | b\n> --|--\n> **«c** | **d»**"],
    ["a | b\n--|--\nc«c | d»d", "a | b\n--|--\nc**«c** | **d»**d"],
    ["«text\n\n| ab | cd |\n| - | - |\n| e | f |\n\nend»", "**«text**\n\n| **ab** | **cd** |\n| - | - |\n| **e** | **f** |\n\n**end»**"],
  ])("each cell gets the format: %s", (before, expected) => {
    expect(after(before, formatCommands.toggleBold)).toBe(expected);
    expect(after(before, (view) => [1, 2].forEach(() => formatCommands.toggleBold(view)))).toBe(before);
  });
});

it.each([
  ["code off", "`a«b»`**[[W]]**", formatCommands.toggleInlineCode],
  ["code off", "`a«b»`**[c](u)**", formatCommands.toggleInlineCode],
  ["italic on", "~~ab«cd»~~x", formatCommands.toggleItalic],
])("a format that would cost a letter another one is not made: %s, %s", (_name, before, act) => {
  expect(after(before, act)).toBe(before);
});

it("a selection from bold into code leaves the bold its markers and the code its fences", () => {
  const before = "**bo«ld**\n\n```\nco»de\n```\n\nafter";
  expect(after(before, typed("z"))).toBe("**boz‸**\n```\nde\n```\n\nafter");
  expect(after(before, (view) => view.dispatch(view.state.replaceSelection(""), { userEvent: "delete.cut" }))).toBe("**bo‸**\n```\nde\n```\n\nafter");
  expect(after(before, (view) => void press(view, "Enter"))).toBe("**bo**\n‸\n```\nde\n```\n\nafter");
  expect(after(before, (view) => void press(view, { key: "Enter", shift: true }))).toBe("**bo**\n‸\n```\nde\n```\n\nafter");
});
