/**
 * Ranges kept up to date by the blocks around each edit are the ranges a
 * fresh read of the document gives, after any run of edits.
 */
import { type Range, RangeValue, StateField, type RangeSet } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { NESTED, parsed, parsedState, randomEdit, SAMPLE, seeded } from "./randomEdits";
import { measureReads } from "./workCounters";
import { nodesNamed, readAfter, readAll } from "./treeRanges";
import { treeEdits } from "./treeEdits";

class Text extends RangeValue {
  constructor(readonly text: string) {
    super();
  }
}

/** Every node of one name, with its text: fences reach far, headings and
 *  paragraphs come and go with single characters. */
const fieldOf = (name: string) => {
  const reader = nodesNamed<Text>(name, (state, node): Range<Text>[] => (node.to > node.from ? [new Text(state.sliceDoc(node.from, node.to)).range(node.from, node.to)] : []));
  const field = StateField.define<RangeSet<Text>>({ create: (state) => readAll(state, reader), update: (value, tr) => readAfter(value, tr, reader), provide: () => treeEdits });
  return { reader, field };
};

function listed(set: RangeSet<Text>): string[] {
  const rows: string[] = [];
  for (const cursor = set.iter(); cursor.value; cursor.next()) rows.push(`${cursor.from}-${cursor.to} ${JSON.stringify(cursor.value.text)}`);
  return rows;
}

describe("a block above the edit", () => {
  it("is read again when the edited line changes how its last line parses", () => {
    // The edit leaves "  -  | ---- |" below the quote's lazy line, and the
    // parser's look at that line splits the paragraph above the edit.
    const doc = "- three\n- four\n  - nested a\n  - nested b\n    > quote in b\n    > - list in the quote\n    >and its second item|\n  - nested c\n\n  | In | Item |\n  | -- | ---- |\n  | 1  | 2    |\n- five\n";
    const from = doc.indexOf("nested c");
    const { reader, field } = fieldOf("Paragraph");
    const state = parsed(parsedState(doc, [field]).update({ changes: { from, to: from + 32 } }).state).update({}).state;
    expect(listed(state.field(field))).toEqual(listed(readAll(state, reader)));
  });
});

describe.each(["FencedCode", "Table", "Paragraph", "BulletList", "OrderedList", "ListItem", "Blockquote", "ATXHeading2"])("%s nodes kept up to date by the blocks around each edit", (name) => {
  it.each([
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((seed) => ["SAMPLE", seed] as const),
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((seed) => ["NESTED", seed] as const),
  ])("match a fresh read after every one of 300 random edits (%s, seed %i)", (sample, seed) => {
    const { reader, field } = fieldOf(name);
    const random = seeded(seed);
    let state = parsedState(sample === "SAMPLE" ? SAMPLE : NESTED, [field]);
    for (let step = 0; step < 300; step++) {
      const spec = randomEdit(state, random);
      state = parsed(state.update(spec).state).update({}).state;
      expect(listed(state.field(field)), `seed ${seed}, step ${step}: ${JSON.stringify(spec.changes)}\n${state.doc.toString()}`).toEqual(listed(readAll(state, reader)));
    }
  });
});


describe("edits inside one block", () => {
  it("read the block once, however many there are", () => {
    let reads = 0;
    const counted = nodesNamed<Text>("ListItem", (state, node): Range<Text>[] => [new Text(state.sliceDoc(node.from, node.to)).range(node.from, node.to)]);
    const reader: typeof counted = (state, tree, span) => (reads++, counted(state, tree, span));
    const field = StateField.define<RangeSet<Text>>({ create: (state) => readAll(state, reader), update: (value, tr) => readAfter(value, tr, reader), provide: () => treeEdits });
    const doc = Array.from({ length: 2000 }, (_, i) => `${i + 1}. item`).join("\n");
    const state = parsedState(doc, [field]);
    const changes = Array.from({ length: 2000 }, (_, i) => ({ from: state.doc.line(i + 1).from, insert: "1" }));
    reads = 0;
    parsed(state.update({ changes }).state);
    expect(reads).toBeLessThanOrEqual(2);
  });
});

describe("readers of one tree", () => {
  it("share its walk, however many there are", () => {
    const steps = (names: readonly string[]): number => {
      const state = parsedState("- item\n".repeat(400), names.map((name) => fieldOf(name).field));
      const changes = { from: 0, insert: "- item\n".repeat(400) };
      return measureReads(() => void parsed(state.update({ changes }).state)).treeSteps;
    };
    const one = steps(["FencedCode"]);
    expect(steps(["FencedCode", "HTMLBlock", "Table", "LinkReference"])).toBeLessThan(one * 1.2);
  });
});
