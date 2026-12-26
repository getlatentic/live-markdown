// @vitest-environment jsdom
import { EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { describe, expect, it } from "vitest";

import { marked, mount, paste, unmount } from "../lineKeys/drive";
import { readSpan } from "./read";

function pasted(before: string, text: string): string {
  const view = mount(before);
  paste(view, { text });
  const after = marked(view);
  unmount(view);
  return after;
}

const CODE = "```\ncode\n```";
const TABLE = "| a | b |\n| - | - |\n| 1 | 2 |";

describe("a paste joins the line it lands in", () => {
  it.each([
    ["# Title‸", "# Other", "# TitleOther‸"],
    ["# ‸", "# Other", "# Other‸"],
    ["- ‸word", "- item ", "- item ‸word"],
    ["- [ ] word‸", "- [ ] one\n- [x] two", "- [ ] wordone\n- [x] two‸"],
    ["- word‸", "- one\n- two", "- wordone\n- two‸"],
    ["> - word‸", "- one\n- two", "> - wordone\n> - two‸"],
    ["- a\n  - word‸\n- z", "- one\n  - sub\n- two", "- a\n  - wordone\n    - sub\n  - two‸\n- z"],
    ["- wo‸rd\n\n  more", "- one\n- two", "- woone\n- two‸rd\n\n  more"],
    ["1. word‸\n2. next", "- one\n- two", "1. wordone\n2. two‸\n3. next"],
    ["- word‸", "one\n\ntwo", "- wordone\n\n  two‸"],
    ["> - one\nword‸", "x\ny", "> - one\nwordx\ny‸"],
    ["> - one\nword‸", "x\n- y", "> - one\nwordx\n> - y‸"],
    ["> ‸word", "# Head\n\nbody", "> # Head\n>\n> body‸word"],
    ["- «word»", "- one\n- two", "- one\n- two‸"],
    ["> word‸", "> one\n> two", "> wordone\n> two‸"],
    ["> ‸", "a\nb\n", "> a\n> b\n> ‸"],
    ["- **wo‸rd**", "- one\n- two", "- **wo**one\n- two‸**rd**"],
    ["word‸", "1. a\n2. b", "worda\n1. b‸"],
    ["> Qa\n> Qb‸\n> Qc", "- Pa\n- Pb", "> Qa\n> QbPa\n> - Pb‸\n>\n> Qc"],
  ])("%j + %j", (before, text, after) => {
    expect(pasted(before, text)).toBe(after);
  });
});

describe("a block that cannot join a line goes on its own", () => {
  it.each([
    ["- word‸", CODE, "- word\n  ```\n  code\n  ```‸"],
    ["wo‸rd", CODE, "wo\n```\ncode\n```\n‸rd"],
    ["# ‸Title", CODE, "```\ncode\n```\n# ‸Title"],
    ["- ‸word", "---\none", "- ___\n  one‸word"],
    ["wo‸rd", "---\none", "wo\n\n---\none‸rd"],
    ["> word‸", TABLE, "> word\n>\n> | a | b |\n> | - | - |\n> | 1 | 2 |‸"],
  ])("%j + %j", (before, text, after) => {
    expect(pasted(before, text)).toBe(after);
  });
});

describe("whole lines go above the line", () => {
  it.each([
    ["- a\n  - ‸word", "- whole\n", "- a\n  - whole\n  - ‸word"],
    ["> ‸word", "- whole\n", "> - whole\n>\n> ‸word"],
    ["# ‸Title", "whole\n", "whole\n# ‸Title"],
    ["1. a\n2. ‸b\n3. c", "2. x\n", "1. a\n2. x\n3. ‸b\n4. c"],
    ["p\n\n12. ‸word", "x\n", "p\n\nx\n\n12. ‸word"],
    ["> - ‸word", "> - one\n> - two\n", "> - one\n> - two\n> - ‸word"],
    ["> ‸word", "> one\n>\n> two\n", "> one\n>\n> two\n> ‸word"],
  ])("%j + %j", (before, text, after) => {
    expect(pasted(before, text)).toBe(after);
  });
});

describe("text that only looks like a marker keeps it", () => {
  it.each([
    ["latency ‸", "> 100ms", "latency > 100ms‸"],
    ["It was ‸", "1984. A good year", "It was 1984. A good year‸"],
    ["It was ‸", "1984. A good year\nfor books", "It was 1984. A good year\nfor books‸"],
    ["- ‸", "1984. A good year", "- 1984. A good year‸"],
    ["- total: ‸", "- 5", "- total: - 5‸"],
    ["see ‸", "# 1 priority", "see # 1 priority‸"],
    ["a «big» day", "1999. Then", "a 1999. Then‸ day"],
    ["a `x ‸` b", "> 5", "a `x > 5‸` b"],
  ])("%j + %j", (before, text, after) => {
    expect(pasted(before, text)).toBe(after);
  });
});

describe("a quote stays a quote", () => {
  it.each([
    ["- ‸", "> q\n> r", "- > q\n  > r‸"],
    ["- ‸tt\n  mm", "> q", "- > q\n\n  ‸tt\n  mm"],
    ["word‸", "> a\n> b", "word\n> a\n> b‸"],
    ["- word‸", "> a\n> b", "- word\n  > a\n  > b‸"],
  ])("%j + %j", (before, text, after) => {
    expect(pasted(before, text)).toBe(after);
  });
});

describe("a selection to the start of the next line leaves that line", () => {
  it.each([
    ["- «w\n»- z", "a\nb\n", "- a\n  b‸\n- z"],
    ["1. «one\n»2. two\n3. three", "- x\n- y\n", "1. x\n2. y‸\n3. two\n4. three"],
    ["> «one\n»> two", "a\nb\n", "> a\n> b‸\n> two"],
    ["- «one\n»- two\n- three", "x\ny", "- x\n  y‸\n- two\n- three"],
  ])("%j + %j", (before, text, after) => {
    expect(pasted(before, text)).toBe(after);
  });
});

describe("whole blocks give way to what is pasted over them", () => {
  it.each([
    ["«# T\n\nbody»", "- p\n- q", "- p\n- q‸"],
    ["«- a\n- b»", "# Title\n\nText", "# Title\n\nText‸"],
    ["«# T\n\nbody»", "1. a\n2. b", "1. a\n2. b‸"],
    ["«- a»", "# Title", "# Title‸"],
    ["«# T\n\nbody\n\n»## Next", "- p\n- q", "- p\n- q‸\n\n## Next"],
    ["x\n\n«# T»\n\ny", "- p\n- q", "x\n\n- p\n- q‸\n\ny"],
    ["«# T\n»\nbody", "- p\n- q\n", "- p\n- q‸\n\nbody"],
    ["x\n\n«- a\n- b\n»\nz", "# H\n\nq\n", "x\n\n# H\n\nq‸\n\nz"],
    ["«# Title»\n\nbody", "## Sub\n\ntext", "## Sub\n\ntext‸\n\nbody"],
    ["x\n«# T»\ny", "- p\n- q", "x\n- p\n- q‸\n\ny"],
    ["x\n«# T»\ny", "2. p\n3. q", "x\n\n2. p\n3. q‸\n\ny"],
    ["«# T»\n\nbody", "one\n\ntwo", "# one\n\ntwo‸\n\nbody"],
    ["| a |\n| - |\n| 1 |\n«# H\n\nx»", "one\ntwo", "| a |\n| - |\n| 1 |\n\none\ntwo‸"],
    ["«# T\n\n## U»\nbody", "| a |\n| - |\n| 1 |", "| a |\n| - |\n| 1 |‸\n\nbody"],
    ["«# T\n\n## U»\nbody", "p\n\n<div>", "p\n\n<div>‸\n\nbody"],
    ["«# H»\nbody", "| a |\n| - |\n| 1 |", "| a |\n| - |\n| 1 |‸\n\nbody"],
    ["«# H»\n\nbody", "1984. A good year", "# 1984. A good year‸\n\nbody"],
    ["- x\n«# T»\n- y", "- p\n- q", "- x\n- p\n- q‸\n- y"],
    ["p\n\n«- a\n- b»\n\nz", "# T\n\nq", "p\n\n# T\n\nq‸\n\nz"],
  ])("%j + %j", (before, text, after) => {
    expect(pasted(before, text)).toBe(after);
  });
});

it.each([
  ["1. «a\n2. b»\n3. c", "- p\n- q\n- r", "1. p\n2. q\n3. r‸\n4. c"],
  ["1. a\n2. «b\n3. c»\n4. d", "- p\n- q\n- r", "1. a\n2. p\n3. q\n4. r‸\n5. d"],
])("counts on past items the paste replaced: %j + %j", (before, text, after) => {
  expect(pasted(before, text)).toBe(after);
});

it.each([
  ["- ‸", "12.", "- 12.‸"],
  ["# ‸", "##", "# ##‸"],
  ["- «word»", "12.", "- 12.‸"],
])("keeps a paste that is a marker alone: %j + %j", (before, text, after) => {
  expect(pasted(before, text)).toBe(after);
});

describe("an item's indented empty line takes the paste into the item", () => {
  it.each([
    ["- a\n\n  ‸", "- p\n- q", "- a\n\n  - p\n  - q‸"],
    ["- a\n  ‸", "- p\n- q", "- a\n  - p\n  - q‸"],
    ["1. a\n\n   ‸", CODE, "1. a\n\n   ```\n   code\n   ```‸"],
    ["> - a\n>\n>   ‸", "- p\n- q", "> - a\n>\n>   - p\n>   - q‸"],
  ])("%j + %j", (before, text, after) => {
    expect(pasted(before, text)).toBe(after);
  });
});

it.each([
  ["- word‸", "    - a\n    - b", "- worda\n- b‸"],
  ["- ‸", "    - a\n      - b\n    - c", "- a\n  - b\n- c‸"],
  ["- word‸", "    - c\n  - d", "- wordc\n- d‸"],
  ["- ‸", "    - a\n    - b\n  - c\n    - d", "- a\n- b\n- c\n  - d‸"],
  ["- a\n\n  ‸", "    - p\n    - q", "- a\n\n  - p\n  - q‸"],
  ["- word‸", "    - x\n- b\n  - c", "- wordx\n- b\n  - c‸"],
  ["- ‸", "  - a\n- b\n  - c", "- a\n- b\n  - c‸"],
  ["- a\n\n  ‸", "    - x\n- b\n  - c", "- a\n\n  - x\n  - b\n    - c‸"],
  ["- ‸", "\n    - aa\n  - bb", "- aa\n- bb‸"],
  ["- ‸", "    - aa\nlazy\n    - bb", "- aa\n  lazy\n- bb‸"],
])("reads a list copied from inside another as a list: %j + %j", (before, text, after) => {
  expect(pasted(before, text)).toBe(after);
});

/** `before` after the edit `changes` made as a paste of the kind `userEvent`. */
function edited(before: string, changes: (selection: { from: number; to: number }) => { from: number; to?: number; insert: string }, userEvent: string): string {
  const view = mount(before);
  view.dispatch({ changes: changes(view.state.selection.main), userEvent });
  const after = view.state.doc.toString();
  unmount(view);
  return after;
}

it.each([
  ["«# T»\nbody", "- p\n- q", "- p\n- q\nbody"],
  ["x\n«# T»\ny", "2. p\n3. q", "x\n2. p\n3. q\ny"],
])("adds nothing to a paste as plain text: %j + %j", (before, text, after) => {
  expect(edited(before, ({ from, to }) => ({ from, to, insert: text }), "input.paste.verbatim").replace(/^# /m, "")).toBe(after);
});

it("leaves the selection where a paste goes elsewhere", () => {
  expect(edited("«# T\n\nbody»\n\nkeep", () => ({ from: 15, insert: "\n\n- more" }), "input.paste")).toBe("# T\n\nbody\n\nkeep\n\n- more");
});

it("pastes more lines than a call takes arguments", () => {
  const text = `${"a\n".repeat(130_000)}b`;
  const view = mount("- w‸");
  paste(view, { text });
  expect(view.state.doc.lines).toBe(130_001);
  expect(view.state.doc.line(130_001).text).toBe("  b");
  unmount(view);
}, 30_000);

it("leaves code as it is written", () => {
  expect(pasted("```\na‸\n```", "- one\n- two")).toBe("```\na- one\n- two‸\n```");
});

const LINES = ["# TT", "- tt", "- tt\n\n  mm", "- [ ] tt", "- a\n  - tt\n- z", "> tt", "> - tt\n> - z", "- > tt", "1. tt\n2. n\n3. m", "tt", "- **tt**", "> 1. tt\n>    mm"];
const PASTES = ["# O", "- i", "> q", "o\np", "o\n\np", "- o\n- p", "r\n- p", "- [ ] o\n- [x] p", "- o\n  - s\n- p", "# H\n\nb", "w\n", "- w\n", CODE, TABLE, "1. o\n2. p", "> o\n> - p", "- o\n\n  p", "---\no", "- ```\n  c\n  ```"];

const letters = (text: string) => (text.match(/[a-zA-Z]/g) ?? []).sort().join("");

/** The line in `text` that ends in `word`, by its containers. */
function containersOf(text: string, word: string): string | undefined {
  const state = EditorState.create({ doc: text, extensions: markdown({ base: markdownLanguage }) });
  const line = readSpan(state, 1, state.doc.lines).lines.find((each) => each.text === word);
  return line?.containers.map((container) => container.kind).join();
}

it("keeps every letter, and the lines around where they were", () => {
  const wrong: unknown[] = [];
  for (const line of LINES) {
    const at = line.search(/tt/i);
    for (const offset of [0, 1, 2]) {
      const before = `${line.slice(0, at + offset)}‸${line.slice(at + offset)}`;
      for (const text of PASTES) {
        const after = pasted(before, text).replace("‸", "");
        // The mark of a pasted task's box is an `x`; its line's box stays.
        const lost = letters(after).replace(/x/g, "") !== letters(line + text).replace(/x/g, "");
        const moved = ["z", "n", "m", "mm"].filter((word) => containersOf(line, word) !== undefined && containersOf(after, word) !== containersOf(line, word));
        if (lost || moved.length > 0) wrong.push({ before, text, after, lost, moved });
      }
    }
  }
  expect(wrong).toEqual([]);
});
