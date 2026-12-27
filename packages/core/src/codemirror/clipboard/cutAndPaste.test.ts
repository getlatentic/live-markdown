// @vitest-environment jsdom
/** Any part of a note, over several lines, goes back as it was: cut and
 *  pasted where it was, or copied and pasted over itself. In another editor,
 *  how far a line is indented can differ, where a number gets longer. */
import type { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { excerpt } from "../inline/excerpt";
import { marked, mount, paste, unmount } from "../lineKeys/drive";
import { LINE_PREFIX } from "../lineKeys/readingCheck";
import { readSpan } from "../structure/read";
import { copiedFrom } from "./copiedFrom";

/** In another editor nothing says that such a list repeats its number, where
 *  one item of it is left. */
const REPEATS = "a list written with one number";

const NOTES = {
  "a nested list": "- aa\n  - bb\n    - cc\n      - dd\n    - ee\n- ff",
  "a numbered list": "1. aa\n   1. bb\n      1. cc\n   2. dd\n2. ee",
  [REPEATS]: "1. aa\n1. bb\n   1. cc\n   1. dd\n1. ee",
  "a list past ten": "9. aa\n10. bb\n    1. cc\n11. dd",
  "items of two paragraphs": "- aa\n\n  bb\n  - cc\n\n    dd\n- ee",
  "a loose list": "- aa\n\n- bb\n\n  - cc\n\n- dd",
  "a quote": "> aa\n> - bb\n>   - cc\n>\n> dd",
  tasks: "- [ ] aa\n- [x] bb\n  - [ ] cc\n- dd",
  headings: "# aa\n\nbb\n\n## cc\n\n- dd",
  "styled text": "- **aa** bb\n  - *cc* dd\n\n`ee` ff",
  "text around a table": "aa\n\nbb\n\n| cc |\n| - |\n| 1 |\n\ndd",
  "code in an item": "- aa\n\n  ```\n  bb\n  ```\n\n- cc\n- dd",
  "code in a quote": "> aa\n>\n> ```\n> bb\n> ```\n>\n> cc",
  "indented code": "aa\n\n    bb\n    cc\n\ndd\n\nee",
  "lines of a paragraph": "aa bb\ncc dd\n\n- ee\n  ff\n  gg",
  "text around code": "aa\n\n```\nbb\n```\n\n- cc\n- dd",
};

const FENCE = /^[ >]*```/;

/** The start of each line, and three places in its text: at its start or in
 *  it, and at its end. In a table none, and of a code block its two ends:
 *  other rules decide what is taken from inside one. */
function placesIn(note: string): number[] {
  let start = 0;
  let inFence = false;
  return note.split("\n").flatMap((line) => {
    const from = start;
    start += line.length + 1;
    const text = from + (LINE_PREFIX.exec(line)?.[0].length ?? 0);
    if (line.startsWith("|")) return line.startsWith("| cc") ? [from] : [];
    if (FENCE.test(line)) {
      inFence = !inFence;
      return inFence ? [from, from + line.indexOf("`")] : [from + line.length];
    }
    if (inFence) return [];
    const inText = line.trim() === "" ? [] : [from + line.length - 2, from + line.length - 1, from + line.length].filter((at) => at >= text && !line.includes("*") && !line.includes("`"));
    return [...new Set([from, text, ...inText, from + line.length])];
  });
}

/** Empty lines after another: a cut leaves one where a code block needs its own line. */
const EMPTY_LINES = /^((?:[^|\n]*\|){2}blank\|)(?:\n(?:[^|\n]*\|){2}blank\|)+$/gm;

/** Each line's markers, how deep it is, and its text. */
const reading = (state: EditorState): string =>
  readSpan(state, 1, state.doc.lines)
    .lines.map(({ containers, marks, leaf, text }) => [containers.map((each) => (each.kind === "item" ? each.marker : ">")).join(" "), marks.size, leaf, text].join("|"))
    .join("\n")
    .replace(EMPTY_LINES, "$1");

/** A cut from a code block's start to past its end, or of all the text above
 *  one, leaves an empty line where it was. One from its end leaves the caret in
 *  the code. */
const besideCode = (note: string, from: number, to: number): boolean => {
  const code = /^([ >]*)```\n[^`]*```/m.exec(note);
  if (!code) return false;
  const starts = [code.index, code.index + code[1].length];
  const end = code.index + code[0].length;
  return from === end || (starts.includes(from) && to > end) || (from === 0 && starts.includes(to));
};

/** What a cut from behind a marker up to a line that is no item leaves reads as a
 *  line the text was copied to: pasted there, it takes a line of its own. */
const readsAsCopied = (note: string, from: number, to: number): boolean =>
  note[to - 1] === "\n" && /^[^\s>-]/.test(note.slice(to)) && /[-#] /.test(note.slice(note.lastIndexOf("\n", from - 1) + 1, from));

/** A cut of all the text of an item right under a line of text puts an empty
 *  line above it, or the item would be text. */
const emptiesItemUnderText = (note: string, from: number, to: number): boolean => {
  const start = note.lastIndexOf("\n", from - 1) + 1;
  const above = note.slice(0, Math.max(start - 1, 0)).split("\n").pop()!;
  const marker = /^[ >]*[-*+] (?:\[.\] )?/.exec(note.slice(start))?.[0];
  return marker !== undefined && from <= start + marker.length && /^[ >]*[a-z]/.test(above) && (to === note.length || note[to] === "\n" || note[to - 1] === "\n");
};

/** A cut from within a line up to one with a marker or an indent joins the two,
 *  and what the second starts with is not in the text cut. */
const joinsMarkedLine = (note: string, from: number, to: number): boolean => note[to - 1] === "\n" && note[from - 1] !== "\n" && from > 0 && /^(?:[ >]|[-*+] |#|\d+[.)] )/.test(note.slice(to));

/** Selections that only the editor they were cut in can put back. */
const needsTheCut = (name: string, note: string, from: number, to: number): boolean => name === REPEATS || besideCode(note, from, to) || readsAsCopied(note, from, to) || emptiesItemUnderText(note, from, to) || joinsMarkedLine(note, from, to);

const shapes = (lines: string[]): string => lines.map((line) => (line === "" ? "empty" : /^[ >]*/.exec(line)![0].length)).join();

/** What is in an item whose marker is cut moves out of it, and an empty line
 *  under one left without text goes: only the editor it was cut in can take
 *  that back. */
function movesContents(note: string, to: number, cut: string): boolean {
  const rest = note.slice(note[to - 1] === "\n" ? to : note.indexOf("\n", to) + 1 || note.length).split("\n");
  return shapes(cut.split("\n").slice(-rest.length)) !== shapes(rest);
}

describe.each(Object.entries(NOTES))("%s", (name, note) => {
  const places = placesIn(note);
  const whole = mount(`${note}‸`);
  const was = reading(whole.state);
  unmount(whole);

  it.each([["cut and pasted back", "cut"], ["cut and pasted in another editor", "elsewhere"], ["pasted over itself", "copied"]] as const)("%s", (_how, way) => {
    const cuts = way !== "copied";
    const wrong: string[] = [];
    let all = 0;
    for (const from of places)
      for (const to of places) {
        if (!note.slice(from, to).includes("\n") || (way === "elsewhere" && needsTheCut(name, note, from, to))) continue;
        all += 1;
        let view = mount(`${note.slice(0, from)}«${note.slice(from, to)}»${note.slice(to)}`);
        const pasted = { text: excerpt(view.state, from, to), from: copiedFrom(view.state, from, to) };
        if (cuts) view.dispatch(view.state.replaceSelection(""), { userEvent: "delete.cut" });
        // Beside a code block, a line break it needs is not cut.
        if (cuts && view.state.doc.toString() === note) {
          unmount(view);
          continue;
        }
        // An editor that does not know of the cut.
        if (way === "elsewhere") {
          const left = marked(view);
          unmount(view);
          view = mount(left);
        }
        const cut = view.state.doc.toString();
        if (way === "elsewhere" && movesContents(note, to, cut)) {
          unmount(view);
          continue;
        }
        paste(view, pasted);
        const after = view.state.doc.toString();
        if (after !== note && (way !== "elsewhere" || reading(view.state) !== was)) wrong.push(JSON.stringify({ selected: note.slice(from, to), ...pasted, ...(cuts && { cut }), after }));
        unmount(view);
      }
    if (way !== "elsewhere" || name !== REPEATS) expect(all).toBeGreaterThan(20);
    expect({ count: wrong.length, of: all, first: wrong.slice(0, 8) }).toEqual({ count: 0, of: all, first: [] });
  }, 60_000);
});

it("puts back text under a list, and the indented text under it", () => {
  const note = "- a\n  - b\n\n«c»\n\n  d";
  const view = mount(note);
  const { from, to } = view.state.selection.main;
  const pasted = { text: excerpt(view.state, from, to), from: copiedFrom(view.state, from, to) };
  view.dispatch(view.state.replaceSelection(""), { userEvent: "delete.cut" });
  paste(view, pasted);
  expect(marked(view)).toBe("- a\n  - b\n\nc‸\n\n  d");
  unmount(view);
});
