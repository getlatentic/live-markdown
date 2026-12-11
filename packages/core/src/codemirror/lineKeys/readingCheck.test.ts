// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { ChangeSet, type ChangeSpec, Text } from "@codemirror/state";

import { check } from "./readingCases";
import { type KeyRun, readingViolations } from "./readingCheck";
import { read } from "./reading";

describe("How CommonMark reads a document, line by line", () => {
  it("gives each line its quotes, items and kind of block", () => {
    const { lines, itemOnLine } = read("> 1. a\n>    b\n\n    code");
    expect(lines.map((line) => [line.path.length, line.leaf])).toEqual([[2, "paragraph"], [2, "paragraph"], [0, "blank"], [0, "code"]]);
    expect(itemOnLine.get(1)).toMatchObject({ ordered: true, number: 1, delimiter: "." });
  });

  it("reads a line of `-` under a paragraph as more of it, as the editor does", () => {
    expect(read("a\n-").lines.map((line) => line.leaf)).toEqual(["paragraph", "paragraph"]);
    expect(read("a\n===\nb\n-").lines.every((line) => line.leaf === "paragraph")).toBe(true);
  });
});

describe("A key that changes how a line it does not act on reads", () => {
  it.each([
    ["a sub-list left as code", "1. a\n   - ‸b\n   - c", { key: "Tab", shift: true }, []],
    ["a quote's item that keeps its list", "> 1. a‸\n> 2. b", "Enter", []],
    ["an item that keeps a number it did not count on to", "1. a‸\n9. b", "Enter", []],
    ["a line that goes on with the paragraph the key moves", "> quoted\n- ‸word text\nafter", "Backspace", []],
    ["an empty item that becomes more of the text above it", "1. a\n   - ‸c\n   5. \n   6. d", "Backspace", []],
  ] as const)("passes %s", (_name, doc, key, expected) => {
    expect(check(doc, key).violations).toEqual(expected);
  });

  /** A key's result written by hand: `before` with `changes` made. */
  const run = (before: string, changes: ChangeSpec, own: { from: number; to: number }): KeyRun => {
    const set = ChangeSet.of(changes, before.length);
    return { before, after: set.apply(Text.of(before.split("\n"))).toString(), changes: set, own, moves: false, onFence: false };
  };

  it("passes a line of the paragraph whose text the key takes", () => {
    expect(readingViolations(run("> - [ ] \nafter", { from: 2, to: 8 }, { from: 1, to: 1 }))).toEqual([]);
  });

  it.each([
    ["text it deletes below its line", run("a\nb\nc", { from: 1, to: 5 }, { from: 1, to: 2 }), "lost"],
    ["lazy text that becomes a sub-list", run(">    1) bc\n      1. bc", [{ from: 10, insert: "\n>    2) " }, { from: 11, insert: "> " }], { from: 1, to: 1 }), "item"],
    ["a quote line whose marks are written twice", run("> bc\n> d", { from: 5, insert: "> " }, { from: 1, to: 1 }), "quotes"],
    ["an item that leaves its list", run("1. a\n2. b\n3. c", { from: 10, insert: "\nx\n\n" }, { from: 1, to: 1 }), "split"],
    ["a number that stops counting on", run("1. a\n2. b\n3. c", { from: 10, to: 11, insert: "5" }, { from: 1, to: 1 }), "count on"],
  ] as const)("finds %s", (_name, keyRun, rule) => {
    expect(readingViolations(keyRun).map((violation) => violation.rule)).toContain(rule);
  });
});
