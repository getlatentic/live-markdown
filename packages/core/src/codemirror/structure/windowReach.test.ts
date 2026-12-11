// @vitest-environment jsdom
// The core reads around the key's lines, not the lists around them: a key
// in a sub-list of a long list reads as much whatever the list's length.
import { describe, expect, it } from "vitest";

import { measureReads, readsAsMuch } from "../core/workCounters";
import { mount, press, unmount } from "../lineKeys/drive";

function readsFor(items: number, key: string, caret: (doc: string) => string): ReturnType<typeof measureReads> {
  // Numbers of one width at every length, so the lines read match.
  const after = Array.from({ length: items }, (_, i) => `${i + 10_001}. item`).join("\n");
  const view = mount(caret(`10000. x\n       1. a\n       2. b\n       3. c\n${after}`));
  try {
    return measureReads(() => press(view, key));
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

function readsInRepeatingList(items: number, key: string, at: string): ReturnType<typeof measureReads> {
  const lines = Array.from({ length: items }, (_, i) => `1. item ${String(i).padStart(5, "0")}`);
  const view = mount(lines.join("\n").replace("1. item 00100", at));
  try {
    return measureReads(() => press(view, key));
  } finally {
    unmount(view);
  }
}

// Its items past the key repeat the number as before: nothing past the
// key's lines changes.
describe("a key in a long list written with one number", () => {
  it.each([
    ["Enter", "1. item 00100‸"],
    ["Enter", "1. ‸item 00100"],
    ["Backspace", "1. ‸item 00100"],
  ])("reads as much on %s whatever the list's length", (key, at) => {
    const small = readsInRepeatingList(500, key, at);
    const large = readsInRepeatingList(5_000, key, at);
    expect(readsAsMuch(large, small), `${JSON.stringify(large)} vs ${JSON.stringify(small)}`).toBe(true);
  });
});

