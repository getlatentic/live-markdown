// @vitest-environment jsdom
/** The keys CodeMirror binds to commands that edit the source. */
import * as stock from "@codemirror/commands";
import { type Command, type EditorView, keymap } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { mathExtension, type MarkdownExtension, wikilinkExtension } from "../extensions";
import { marked, mount, unmount } from "../lineKeys/drive";

interface Bound {
  name: string;
  run: Command;
}

/** Every key bound in `view`, by its name on a Mac, with its commands in order. */
function keysOf(view: EditorView): Map<string, Bound[]> {
  const names = new Map<unknown, string>(Object.entries(stock).map(([name, command]) => [command, name]));
  const keys = new Map<string, Bound[]>();
  for (const binding of view.state.facet(keymap).flat()) {
    for (const [prefix, run] of [["", binding.run], ["Shift-", binding.shift]] as const) {
      const key = binding.mac ?? binding.key;
      if (!run || !key) continue;
      const parts = (prefix + key).split("-");
      const chord = [...parts.slice(0, -1).sort(), parts[parts.length - 1]].join("-");
      keys.set(chord, [...(keys.get(chord) ?? []), { name: names.get(run) ?? "", run }]);
    }
  }
  return keys;
}

function pressed(before: string, chord: string, modules: readonly MarkdownExtension[] = []): string {
  const view = mount(before, modules);
  const bound = keysOf(view).get(chord);
  if (!bound) throw new Error(`${chord} is not bound`);
  bound.some(({ run }) => run(view));
  const after = marked(view);
  unmount(view);
  return after;
}

/** The commands of CodeMirror that may be the first a key runs: they move the
 *  caret or the selection, or take edits back. */
const MOVES = /^(?:cursor|select|simplifySelection$|addCursor|(?:un|re)do(?:Selection)?$|toggleTabFocusMode$)/;

it("no key leaves an edit to CodeMirror's own commands", () => {
  const view = mount("a‸");
  const left = [...keysOf(view)].filter(([, [first]]) => first.name !== "" && !MOVES.test(first.name)).map(([key, [first]]) => `${key}: ${first.name}`);
  unmount(view);
  expect(left).toEqual([]);
});

describe("the other names of a key do what it does", () => {
  const NOTES = ["a **b**‸ c", "a ‸**b** c", "- one\n- ‸two", "- one‸\n- two", "1. a\n2. ‸b\n3. c", "# ‸Head", "- [ ] ‸a", "> ‸a", "one‸\n\n# Head", "- a\n- b‸", "a «b\n- c» d", "```\n‸x\n```", "text‸"];
  it.each([
    ["Shift-Backspace", "Backspace"],
    ["Ctrl-h", "Backspace"],
    ["Ctrl-d", "Delete"],
    ["Alt-Ctrl-h", "Alt-Backspace"],
    ["Mod-]", "Tab"],
    ["Mod-[", "Shift-Tab"],
  ])("%s as %s", (key, plain) => {
    for (const note of NOTES) expect(pressed(note, key), note).toBe(pressed(note, plain));
  });
});

describe("a line", () => {
  it.each([
    ["Mod-Enter", "- a‸b\n- c", "- ab\n- ‸\n- c"],
    ["Mod-Enter", "1. a‸b\n2. c", "1. ab\n2. ‸\n3. c"],
    ["Mod-Enter", "# T‸T\n\nx", "# TT\n‸\n\nx"],
    ["Ctrl-o", "1. a‸b\n2. c", "1. a‸\n2. b\n3. c"],
    ["Ctrl-o", "> a‸b", "> a‸\n> b"],
    ["Mod-Enter", "x\n\n‸| a |\n| - |\n| c |", "x\n\n| a |\n| - |\n| c |\n‸"],
    ["Ctrl-o", "a **b‸b** c", "a **b‸\nb** c"],
    ["Ctrl-o", "a **‸bold** c", "a ‸\n**bold** c"],
    ["Mod-Shift-k", "1. a\n2. b‸b\n3. c", "1. a\n2. ‸c"],
    ["Mod-Shift-k", "‸1. a\n2. b", "1. ‸b"],
    ["Mod-Shift-k", "a\n\nb‸b", "a\n‸"],
    ["Mod-Shift-k", "o‸ne", "‸"],
    ["Mod-Shift-k", "a\n\n| b |\n| - |\n| c |‸\n\nd", "a\n\n‸\nd"],
  ])("%s: %j", (key, before, after) => {
    expect(pressed(before, key)).toBe(after);
  });
});

describe("Ctrl-t", () => {
  it.each([
    ["a‸b", "ba‸"],
    ["ab‸", "ba‸"],
    ["a**‸b**", "b**a‸**"],
    ["- ‸ab", "- ‸ab"],
    ["- a‸", "- a‸"],
    ["a\n‸b", "a\n‸b"],
    ["- a\n  - ‸b", "- a\n  - ‸b"],
    ["a b‸c d", "a cb‸ d"],
    ["a ‸b", "ab ‸"],
    // A space beside a hidden marker would bring it into view.
    ["a **‸b c** d", "ab ‸ **c** d"],
    ["**a‸** b", "**a‸** b"],
    ["a **b‸** c", "a **b‸** c"],
    ["see ‸`code`", "seec` ‸ode`"],
    ["&amp;‸a", "&amp;‸a"],
    ["\\*‸a", "\\*‸a"],
    ["<b>‸a</b>", "<b>‸a</b>"],
    ["```\na‸b\n```", "```\nba‸\n```"],
  ])("swaps the letters around the caret, and no marker: %j", (before, after) => {
    expect(pressed(before, "Ctrl-t")).toBe(after);
  });
});

it.each(["a‸[[w]]", "$x$‸ a"])("Ctrl-t takes no letter from the name of a note or from a formula: %s", (note) => {
  expect(pressed(note, "Ctrl-t", [wikilinkExtension, mathExtension])).toBe(note);
});

it.each(["Mod-/", "Ctrl-A", "Alt-Mod-\\"])("%s writes nothing around text", (key) => {
  for (const note of ["a‸b", "- a‸b", "- «a\n- b»", "```\na‸b\n```", "te«xt\n\n```js\nx = 1»\n```", "```js\nx «= 1\n```\n\nte»xt"]) expect(pressed(note, key)).toBe(note);
});
