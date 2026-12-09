/**
 * Ranges kept up to date by the blocks around each edit are the ranges a
 * fresh read of the document gives, after any run of edits.
 */
import { type EditorState, type Range, RangeValue, StateField, type RangeSet, type TransactionSpec } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { parsed, parsedState, randomEdit, SAMPLE, seeded } from "./randomEdits";
import { nodesNamed, readAfter, readAll } from "./treeRanges";

class Text extends RangeValue {
  constructor(readonly text: string) {
    super();
  }
}

/** Every node of one name, with its text: fences reach far, headings and
 *  paragraphs come and go with single characters. */
const fieldOf = (name: string) => {
  const reader = nodesNamed<Text>(name, (state, node): Range<Text>[] => (node.to > node.from ? [new Text(state.sliceDoc(node.from, node.to)).range(node.from, node.to)] : []));
  const field = StateField.define<RangeSet<Text>>({ create: (state) => readAll(state, reader), update: (value, tr) => readAfter(value, tr, reader) });
  return { reader, field };
};

function listed(set: RangeSet<Text>): string[] {
  const rows: string[] = [];
  for (const cursor = set.iter(); cursor.value; cursor.next()) rows.push(`${cursor.from}-${cursor.to} ${JSON.stringify(cursor.value.text)}`);
  return rows;
}

describe.each(["FencedCode", "Table", "Paragraph", "BulletList", "Blockquote", "ATXHeading2"])("%s nodes kept up to date by the blocks around each edit", (name) => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])("match a fresh read after every one of 300 random edits (seed %i)", (seed) => {
    const { reader, field } = fieldOf(name);
    const random = seeded(seed);
    let state = parsedState(SAMPLE, [field]);
    for (let step = 0; step < 300; step++) {
      const spec = randomEdit(state, random);
      state = parsed(state.update(spec).state).update({}).state;
      expect(listed(state.field(field)), `seed ${seed}, step ${step}: ${JSON.stringify(spec.changes)}\n${state.doc.toString()}`).toEqual(listed(readAll(state, reader)));
    }
  });
});

/** Up to five edits in one transaction, each in the document before it. */
function severalEdits(state: EditorState, random: () => number): TransactionSpec {
  const changes = [];
  let at = 0;
  for (let n = 1 + Math.floor(random() * 5); n > 0 && at <= state.doc.length; n--) {
    const spec = randomEdit(state, random).changes as { from: number; to?: number; insert?: string };
    const from = Math.max(at, spec.from);
    const to = Math.min(state.doc.length, Math.max(from, spec.to ?? from));
    changes.push({ from, to, insert: spec.insert ?? "" });
    at = to + 1;
  }
  return { changes };
}

describe.each(["FencedCode", "Paragraph", "BulletList", "OrderedList"])("%s nodes kept up to date through several edits at once", (name) => {
  it.each([1, 2, 3, 4, 5, 6])("match a fresh read after every one of 200 random transactions (seed %i)", (seed) => {
    const { reader, field } = fieldOf(name);
    const random = seeded(seed);
    let state = parsedState(SAMPLE, [field]);
    for (let step = 0; step < 200; step++) {
      const spec = severalEdits(state, random);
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
    const field = StateField.define<RangeSet<Text>>({ create: (state) => readAll(state, reader), update: (value, tr) => readAfter(value, tr, reader) });
    const doc = Array.from({ length: 2000 }, (_, i) => `${i + 1}. item`).join("\n");
    const state = parsedState(doc, [field]);
    const changes = Array.from({ length: 2000 }, (_, i) => ({ from: state.doc.line(i + 1).from, insert: "1" }));
    reads = 0;
    parsed(state.update({ changes }).state);
    expect(reads).toBeLessThanOrEqual(2);
  });
});
