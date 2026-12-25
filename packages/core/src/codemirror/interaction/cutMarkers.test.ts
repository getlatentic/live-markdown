// @vitest-environment jsdom
/** Where a selection cuts through a span, its marker is written again at the
 *  cut. A marker is one only beside certain characters, so it goes to the
 *  nearest place where it is read as one. */

import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { highlightExtension } from "../extensions";
import { marked, mount, press, type, unmount } from "../lineKeys/drive";
import { seen } from "../seen/seen";

function after(before: string, act: (view: EditorView) => void): { doc: string; seen: string } {
  const view = mount(before, [highlightExtension]);
  try {
    act(view);
    return { doc: marked(view), seen: seen(view) };
  } finally {
    unmount(view);
  }
}

const backspace = (view: EditorView) => void press(view, "Backspace");

describe("a cut that leaves", () => {
  it.each([
    ["a sign at the end of bold", "**a.«b** c»d", "**a**.‸d"],
    ["signs at the end of struck text", "~~a!?«b~~ c»d", "~~a!~~?‸d"],
    ["a sign at the start of bold", "a«b **c»,d**", "a‸,**d**"],
    ["a sign before a space", "**a.«b** c» d", "**a.‸** d"],
    ["an escaped sign", "**a\\*«b** c»d", "**a**\\*‸d"],
    ["an entity", "**a&amp;«b** c»d", "**a**&amp;‸d"],
    ["a link at the end of bold", "**a [l](u)«b** c»d", "**a** [l](u)‸d"],
    ["nothing else in bold but a link", "**[l](u)«b** c»d", "[l](u)‸d"],
    ["nothing else in bold but code", "**`x`«b** c»d", "`x`‸d"],
    ["a highlight in bold", "**==a«b==** c»d", "==a‸==d"],
    ["struck text in bold", "**x ~~a«b~~** c»d", "**x** ~~a‸~~d"],
    ["only signs in bold", "**.«b** c»d", ".‸d"],
    ["an underscore against a letter", "_a«b_ c»d", "*a‸*d"],
    ["two underscores against a letter", "__a«b__ c»d", "**a‸**d"],
    ["a letter against an underscore", "a«b _c»d_", "a‸*d*"],
    ["code in one backtick, then in two", "`a«b` c ``d»`e``", "``a‸`e``"],
    ["code in two backticks, then in one", "``a`«b`` c `d»e`", "``a`‸e``"],
    ["an escaped sign with no escape", "a\\«*b» c", "a‸ c"],
    ["a letter with an escaped sign after it", "a«b\\»*c", "a‸\\*c"],
  ])("%s", (_name, before, expected) => {
    expect(after(before, backspace).doc).toBe(expected);
  });

  it("is written so with a sign typed over it", () => {
    expect(after("**a«b** c»d", (view) => type(view, ".")).doc).toBe("**a**.‸d");
    expect(after("**a«b** c»d", (view) => type(view, "x")).doc).toBe("**ax‸**d");
  });

  it.each([
    ["**a.**\n‸b", "a.b"],
    ["`a`\n‸``b``", "ab"],
    ["a\n‸**.b**", "a.b"],
  ])("shows no marker where lines join: %j", (before, expected) => {
    expect(after(before, backspace).seen).toBe(expected);
  });
});

describe("a selection dragged to another place", () => {
  function dragged(before: string, to: number) {
    return after(before, (view) => {
      const { from, to: end } = view.state.selection.main;
      const text = view.state.sliceDoc(from, end);
      const changes = view.state.changes([{ from, to: end }, { from: to, insert: text }]);
      view.dispatch({ changes, selection: EditorSelection.range(changes.mapPos(to, -1), changes.mapPos(to, 1)), userEvent: "move.drop" });
    });
  }

  it.each([
    ["**ab«c** d»ef gh", 14, "**ab**ef gh**«c** d»"],
    ["x «y **ab»c** end", 15, "x **c** end«y **ab»**"],
    ["«ab» cd", 4, " c«ab»d"],
    ["**ab** «**cd**» e", 3, "**a«cd»b**  e"],
    ["«**ab**» `cd` e", 9, " `c«ab»d` e"],
    ["«[ab](u)» c [de](v)", 12, " c [d«ab»e](v)"],
  ])("takes its style along: %s", (before, to, expected) => {
    expect(dragged(before, to).doc).toBe(expected);
  });
});
