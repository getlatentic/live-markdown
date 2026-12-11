// @vitest-environment jsdom
// The core reads around the key's lines, not the lists around them: a key
// in a sub-list of a long list reads as much whatever the list's length.
import { forceParsing, syntaxTree } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { measureReads, readsAsMuch } from "../core/workCounters";
import { mount, press, unmount } from "../lineKeys/drive";

/** What `key` reads in `view`, from a tree that covers the document, as
 *  an open note's does once its parse has caught up. */
function readsOfKey(view: EditorView, key: string): ReturnType<typeof measureReads> {
  forceParsing(view, view.state.doc.length, 1e9);
  if (syntaxTree(view.state).length < view.state.doc.length) throw new Error("the tree does not cover the document");
  return measureReads(() => press(view, key));
}

function readsFor(items: number, key: string, caret: (doc: string) => string): ReturnType<typeof measureReads> {
  // Numbers of one width at every length, so the lines read match.
  const after = Array.from({ length: items }, (_, i) => `${i + 10_001}. item`).join("\n");
  const view = mount(caret(`10000. x\n       1. a\n       2. b\n       3. c\n${after}`));
  try {
    return readsOfKey(view, key);
  } finally {
    unmount(view);
  }
}

describe("a key in a sub-list of a long ordered list", () => {
  it.each([
    ["Enter", (doc: string) => doc.replace("2. b", "2. b‸")],
    ["Backspace", (doc: string) => doc.replace("2. b", "2. ‸b")],
  ])("reads as much on %s whatever the list's length", (key, caret) => {
    const small = readsFor(500, key, caret);
    const large = readsFor(5_000, key, caret);
    expect(readsAsMuch(large, small), `${JSON.stringify(large)} vs ${JSON.stringify(small)}`).toBe(true);
  });
});

/** `at(n)` marks the caret on the item named `n`, here the 100th, or with
 *  `fromEnd` the 50th from the list's end. */
function readsInRepeatingList(items: number, key: string, at: (name: string) => string, fromEnd = false): ReturnType<typeof measureReads> {
  const name = (i: number) => `item ${String(i).padStart(5, "0")}`;
  const lines = Array.from({ length: items }, (_, i) => `1. ${name(i)}`);
  const target = name(fromEnd ? items - 50 : 100);
  const view = mount(lines.join("\n").replace(`1. ${target}`, at(target)));
  try {
    return readsOfKey(view, key);
  } finally {
    unmount(view);
  }
}

// Its items past the key repeat the number as before: nothing past the
// key's lines changes.
describe("a key in a long list written with one number", () => {
  it.each([
    ["Enter", (name: string) => `1. ${name}‸`, false],
    ["Enter", (name: string) => `1. ‸${name}`, false],
    ["Backspace", (name: string) => `1. ‸${name}`, false],
    ["Enter", (name: string) => `1. ‸${name}`, true],
    ["Enter", (name: string) => `1. ${name}‸`, true],
  ])("reads as much on %s whatever the list's length", (key, at, fromEnd) => {
    const small = readsInRepeatingList(500, key, at, fromEnd);
    const large = readsInRepeatingList(5_000, key, at, fromEnd);
    // Lines measure the core's window. Near the list's end, drawing each
    // item's number walks the items before it, which tree steps would count.
    expect(large.linesRead, `${JSON.stringify(large)} vs ${JSON.stringify(small)}`).toBeLessThanOrEqual(small.linesRead);
  });
});

function readsJoiningLists(items: number, written: (i: number) => string): ReturnType<typeof measureReads> {
  const list = (from: number, length: number) => Array.from({ length }, (_, i) => `${written(from + i)}. item`).join("\n");
  const view = mount(`${list(10_000, items)}\n\n«para\nmore»\n\n${list(20_000, 200)}`);
  try {
    return readsOfKey(view, "Backspace");
  } finally {
    unmount(view);
  }
}

// How the first list numbers stands in the tree at its start: the join
// reads no further up it, whatever its length.
describe("a deletion that joins two long lists", () => {
  it.each([
    ["written with one number", () => "1"],
    ["counting", (i: number) => String(i)],
  ])("reads as much whatever the first list's length, %s", (_, written) => {
    const small = readsJoiningLists(200, written);
    const large = readsJoiningLists(2_000, written);
    expect(large.linesRead, `${JSON.stringify(large)} vs ${JSON.stringify(small)}`).toBeLessThan(small.linesRead * 2);
  });
});

function readsInListOpeningRepeated(items: number): ReturnType<typeof measureReads> {
  const lines = ["1. a", "1. b", ...Array.from({ length: items }, (_, i) => `${10_002 + i}. item`)];
  lines[101] += "‸";
  const view = mount(lines.join("\n"));
  try {
    return readsOfKey(view, "Enter");
  } finally {
    unmount(view);
  }
}

// The new item repeats the number before it; no number past it changes.
describe("Enter in a long list that opens repeated and then counts", () => {
  it("reads as much whatever the list's length", () => {
    const small = readsInListOpeningRepeated(500);
    const large = readsInListOpeningRepeated(5_000);
    expect(large.linesRead, `${JSON.stringify(large)} vs ${JSON.stringify(small)}`).toBeLessThanOrEqual(small.linesRead);
  });
});

