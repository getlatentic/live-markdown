// @vitest-environment jsdom
/** Every line of small notes moved and copied, both ways. */
import { describe, expect, it } from "vitest";

import { marked, mount, press, unmount } from "../lineKeys/drive";
import { readSpan } from "./read";

const NOTES = [
  "aa\nbb\ncc", "aa\n\nbb\n\ncc", "# aa\n\nbb\n\n## cc", "# aa\nbb\n# cc", "- aa\n- bb\n- cc", "1. aa\n2. bb\n3. cc", "1. aa\n1. bb\n1. cc", "5. aa\n6. bb\n\nxx",
  "- aa\n  - bb\n  - cc\n- dd\n  - ee", "1. aa\n   1. bb\n2. cc\n3. dd", "9. aa\n   - bb\n10. cc\n11. dd", "- [ ] aa\n- [x] bb\n  - [ ] cc", "- aa\n\n- bb\n\n- cc", "- aa\n\n  bb\n\n  cc\n- dd", "- aa\n  bb\n- cc",
  "> aa\n> bb\n\ncc", "> aa\n>\n> bb", "> - aa\n> - bb\n> - cc", "> 1. aa\n> 2. bb\n\ncc", "- > aa\n- bb", "aa\n- bb\n- cc", "- aa\n- bb\n\ncc\n\n1. dd\n2. ee",
  "aa\n\n```\nbb\ncc\n```\n\ndd", "- aa\n  ```\n  bb\n  cc\n  ```\n- dd", "aa\n\n| bb |\n| -- |\n| cc |\n\ndd", "aa\n\n---\n\nbb", "aa\n==\n\nbb", "**aa** bb\n*cc*", "aa\n\n$$\nbb\n$$\n\ncc", "<div>\naa\n</div>\n\nbb", "aa\n\n",
];

const letters = (text: string) => text.replace(/[^a-z]/g, "").split("").sort().join("");

function readings(note: string): string[] {
  const view = mount(`${note}‸`);
  const lines = readSpan(view.state, 1, view.state.doc.lines).lines.filter((line) => line.leaf !== "blank");
  unmount(view);
  return lines.map((line) => `${line.containers.map((each) => (each.kind === "item" ? "i" : "q")).join("")}|${line.marks.size}|${line.leaf}|${line.text.trim()}`).sort();
}

const pressed = (before: string, key: string, shift = false): string => {
  const view = mount(before);
  view.contentDOM.focus();
  press(view, { key, shift, option: true });
  const after = marked(view);
  unmount(view);
  return after;
};

/** A list's number may have grown and shrunk, and a gap once needed stays. */
const spacing = (note: string): string => note.replace(/ +/g, " ").replace(/\n+/g, "\n");

/** At its edge a paragraph moves whole. On the way back its line has another
 *  line of it to go past. */
const MOVED_WHOLE = ["> aa\n> b‸b\n\ncc"];

/** The caret in each line of each note. */
const places = NOTES.flatMap((note) => note.split("\n").flatMap((line, i, lines) => {
  if (!/[a-z]{2}/.test(line)) return [];
  const from = lines.slice(0, i).join("\n").length + (i > 0 ? 1 : 0) + line.search(/[a-z]{2}/) + 1;
  return [`${note.slice(0, from)}‸${note.slice(from)}`];
}));

describe.each([["down", "ArrowDown", "ArrowUp"], ["up", "ArrowUp", "ArrowDown"]])("%s", (_way, key, back) => {
  it("moves a line, and every line reads as it did", () => {
    const wrong: unknown[] = [];
    let moved = 0;
    for (const before of places) {
      const after = pressed(before, key);
      if (after !== before) moved += 1;
      const [was, is] = [before, after].map((note) => readings(note.replace("‸", "")));
      if (was.join("\n") !== is.join("\n") || after[after.indexOf("‸") + 1] !== before[before.indexOf("‸") + 1]) wrong.push({ before, after });
    }
    expect(moved).toBeGreaterThan(places.length / 3);
    expect(wrong).toEqual([]);
  });

  it("comes back with the other key", () => {
    const wrong: unknown[] = [];
    for (const before of places) {
      const after = pressed(before, key);
      if (after === before) continue;
      const again = pressed(after, back);
      if (spacing(again) !== spacing(before) && !MOVED_WHOLE.includes(before)) wrong.push({ before, after, again });
    }
    expect(wrong).toEqual([]);
  });

  it("copies a line and leaves the others", () => {
    const wrong: unknown[] = [];
    for (const before of places) {
      const after = pressed(before, key, true);
      const [was, is] = [before, after].map((note) => readings(note.replace("‸", "")));
      const left = [...is];
      for (const line of was) if (left.includes(line)) left.splice(left.indexOf(line), 1);
      const added = letters(after).length - letters(before).length;
      if (added <= 0 || left.length !== is.length - was.length || left.some((line) => !was.includes(line))) wrong.push({ before, after });
    }
    expect(wrong).toEqual([]);
  });
});

describe("Option and an arrow", () => {
  it.each([
    ["an item goes with all that is in it", "- a‸\n  - k\n- b", "ArrowDown", "- b\n- a‸\n  - k"],
    ["the list counts on", "1. a‸\n2. b\n3. c", "ArrowDown", "1. b\n2. a‸\n3. c"],
    ["a sub-item goes into the next item", "- a\n  - b‸\n- c", "ArrowDown", "- a\n- c\n  - b‸"],
    ["a paragraph goes past the list under it", "a‸\n\n- b\n- c\n\nd", "ArrowDown", "- b\n- c\n\na‸\n\nd"],
    ["the last item stays in its list", "- a\n- b‸\n\nc", "ArrowDown", "- a\n- b‸\n\nc"],
    ["all the lines selected go", "- «a\n- b»\n- c", "ArrowDown", "- c\n- «a\n- b»"],
    ["bold that goes on past the line keeps it there", "**aa‸\nbb** cc", "ArrowDown", "**aa‸\nbb** cc"],
    ["a line does not come between bold and its end", "*a\nb*\nc‸c", "ArrowUp", "*a\nb*\nc‸c"],
    ["a line break written as a backslash stays between its lines", "aa‸\\\nbb", "ArrowDown", "aa‸\\\nbb"],
    ["code that goes on past the line keeps it there", "`aa‸\nbb` cc", "ArrowDown", "`aa‸\nbb` cc"],
    ["a line with its break selected goes up", "aa\n«bb\n»cc\ndd", "ArrowUp", "«bb\n»aa\ncc\ndd"],
    ["a line with its break selected goes down", "«aa\n»bb\ncc", "ArrowDown", "bb\n«aa\n»cc"],
    ["items with their break selected go up", "- a\n- b\n«- c\n»- d", "ArrowUp", "- a\n«- c\n»- b\n- d"],
    ["an empty line selected behind it stays", "- a\n«- b\n\n»c", "ArrowUp", "«- b\n»- a\n\nc"],
    ["the space between two paragraphs stays", "aa\n‸\nbb", "ArrowDown", "aa\n‸\nbb"],
    ["an empty line of code stays in its block", "```\naa\n‸\n```", "ArrowDown", "```\naa\n‸\n```"],
    ["an empty line of code goes past the next", "```\n‸\naa\n```", "ArrowDown", "```\naa\n‸\n```"],
    ["a line of code stays in its block", "```\na‸\n```\n\nb", "ArrowDown", "```\na‸\n```\n\nb"],
  ])("%s", (_name, before, key, after) => {
    expect(pressed(before, key)).toBe(after);
  });
});

it("a table copied is a table of its own", () => {
  const table = "| a |\n| - |\n| b |";
  expect(pressed(`${table}‸`, "ArrowDown", true)).toBe(`${table}\n\n${table}‸`);
});
