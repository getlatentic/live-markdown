import { describe, expect, it } from "vitest";

import { LabelCounts } from "./labelCounts";

describe("label counts", () => {
  it("are the same counts when a label keeps its count", () => {
    const counts = LabelCounts.empty.with("a", 2);
    expect(counts.with("a", 2)).toBe(counts);
    expect(counts.with("b", 0)).toBe(counts);
  });

  it("keep no trace of a label that lost its last count", () => {
    // Labels typed one key at a time pass through many names; a trie that
    // kept the branches of each would grow with every key.
    let counts = LabelCounts.empty.with("kept", 1);
    for (let i = 0; i < 200; i++) counts = counts.with(`passing ${i}`, 1).with(`passing ${i}`, 0);
    expect(counts).toEqual(LabelCounts.empty.with("kept", 1));
    expect(counts.with("kept", 0)).toEqual(LabelCounts.empty);
  });

  it("count each label apart, whatever its hash shares with another", () => {
    let counts = LabelCounts.empty;
    for (let i = 0; i < 2_000; i++) counts = counts.with(`label ${i}`, (i % 3) + 1);
    expect(counts.size).toBe(2_000);
    for (let i = 0; i < 2_000; i++) expect(counts.count(`label ${i}`)).toBe((i % 3) + 1);
    expect(new Set(counts.labels()).size).toBe(2_000);
  });
});
