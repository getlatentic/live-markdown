// @vitest-environment jsdom
/** Every stretch of a nested list, copied and pasted in an item: each line is
 *  an item still, under the item it was under where that was copied too. The
 *  copy is whole lines, as from another editor, or this editor's own. */
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { expect, it } from "vitest";

import { copiedFrom } from "../clipboard/copiedFrom";
import { excerpt } from "../inline/excerpt";
import { hidesMarkers } from "../core/markersHidden";
import { editorDialect } from "../editorDialect";
import { marked, mount, paste, type Pasted, unmount } from "../lineKeys/drive";
import { readSpan } from "./read";

const LISTS = {
  bullets: "- aa\n  - bb\n    - cc\n      - dd\n    - ee\n- ff\n  - gg\n    - hh\n  - ii\n- jj",
  numbers: "1. aa\n   1. bb\n      1. cc\n         1. dd\n      2. ee\n2. ff\n   1. gg\n      1. hh\n   2. ii\n3. jj",
  tabs: "- aa\n\t- bb\n\t\t- cc\n\t\t\t- dd\n\t\t- ee\n- ff\n\t- gg\n\t\t- hh\n\t- ii\n- jj",
};
const PLACES = ["- ‸", "- word‸", "- word\n\n  ‸", "> - ‸", "1. ‸", "- a\n  - ‸\n- z"];

/** The word of each item with the word of the item it is in, "code" for a line of code. */
function parents(doc: string): Map<string, string> {
  const state = EditorState.create({ doc, extensions: markdown({ base: markdownLanguage, extensions: [...editorDialect] }) });
  const found = new Map<string, string>();
  const open: { depth: number; word: string }[] = [];
  for (const line of readSpan(state, 1, state.doc.lines).lines) {
    const word = /([a-z])\1$/.exec(line.text)?.[0];
    if (!word) continue;
    if (line.leaf !== "Paragraph") found.set(word, "code");
    const depth = line.containers.filter(({ kind }) => kind === "item").length;
    while (open.length > 0 && open[open.length - 1].depth >= depth) open.pop();
    if (!found.has(word)) found.set(word, open[open.length - 1]?.word ?? "");
    open.push({ depth, word });
  }
  return found;
}

type Copy = (list: string, first: number, last: number) => Pasted;
const COPIES: Record<string, Copy> = {
  "whole lines": (list, first, last) => ({ text: list.split("\n").slice(first, last + 1).join("\n") }),
  "from the text of an item": (list, first, last) => {
    const state = EditorState.create({ doc: list, extensions: [markdown({ base: markdownLanguage, extensions: [...editorDialect] }), hidesMarkers.of(true)] });
    const from = state.doc.line(first + 1).to - 2;
    return { text: excerpt(state, from, state.doc.line(last + 1).to), from: copiedFrom(state, from, state.doc.line(last + 1).to) };
  },
};

const CASES = Object.entries(COPIES).flatMap(([how, copy]) => Object.entries(LISTS).map(([name, list]) => [how, name, list, copy] as const));

it.each(CASES)("keeps each item under its parent: %s, %s", (_how, _name, list, copy) => {
  const lines = list.split("\n");
  const was = parents(list);
  const wrong: string[] = [];
  for (const place of PLACES)
    for (let first = 0; first < lines.length; first++)
      for (let last = first + 1; last < lines.length; last++) {
        const copied = copy(list, first, last);
        const words = new Set(lines.slice(first, last + 1).map((line) => line.trim().slice(-2)));
        const view = mount(place);
        paste(view, copied);
        const after = marked(view).replace("‸", "");
        unmount(view);
        const is = parents(after);
        for (const word of words) {
          const parent = was.get(word)!;
          if (is.get(word) !== (words.has(parent) ? parent : "")) wrong.push(`${JSON.stringify(place)} + ${JSON.stringify(copied)} -> ${JSON.stringify(after)}: ${word} under ${is.get(word)}`);
        }
      }
  expect({ count: wrong.length, first: wrong.slice(0, 8) }).toEqual({ count: 0, first: [] });
}, 60_000);
