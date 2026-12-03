/**
 * A key inside one long block costs what the block's neighbourhood costs, not
 * what the block costs: a list, a quote or a paragraph can be the whole
 * document.
 */
import { syntaxTree } from "@codemirror/language";
import { EditorState, type Range, RangeValue, StateField, type RangeSet } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { editedBlocks } from "./editedBlocks";
import { parsedState } from "./randomEdits";
import { nodesNamed, readAfter, readAll } from "./treeRanges";

class Mark extends RangeValue {}

const fences = nodesNamed<Mark>("FencedCode", (_state, node): Range<Mark>[] => [new Mark().range(node.from, node.to)]);
const fenceField = StateField.define<RangeSet<Mark>>({ create: (state) => readAll(state, fences), update: (value, tr) => readAfter(value, tr, fences) });

function repeated(line: (i: number) => string, count: number): string {
  let doc = "";
  for (let i = 0; i < count; i++) doc += line(i) + "\n";
  return doc;
}

const LONG = {
  list: repeated((i) => `- item **${i}** with \`code\``, 2_000),
  "nested list": "- top\n" + repeated((i) => `  - item ${i} with *some* text`, 2_000),
  quote: repeated((i) => `> quoted paragraph ${i} with *emphasis*\n>`, 2_000),
  "list in a quote": repeated((i) => `> - quoted item ${i}`, 2_000),
  paragraph: repeated((i) => `line ${i} of one paragraph with *emphasis*`, 2_000),
};

/** A key typed at the end of the line in the middle of `doc`. The state
 *  after it is built, and its fields read, on the first `tr.state`. */
function keyInTheMiddle(doc: string, extensions = [fenceField]) {
  const state = parsedState(doc, extensions);
  const middle = state.doc.lineAt(Math.floor(doc.length / 2));
  return state.update({ changes: { from: middle.to, insert: "x" } });
}

describe.each(Object.entries(LONG))("a key in the middle of a long %s", (_name, doc) => {
  it("reads a few nodes, not the block", () => {
    const tr = keyInTheMiddle(doc);
    expect(countEntered(() => tr.state)).toBeLessThan(50);
  });

  it("keeps the ranges a fresh read gives", () => {
    const { state } = keyInTheMiddle(doc);
    expect(state.field(fenceField).size).toBe(readAll(state, fences).size);
  });
});

describe("the span of a key in a container", () => {
  it.each(["list", "nested list", "quote", "list in a quote"] as const)("in a long %s is a few lines", (name) => {
    const tr = keyInTheMiddle(LONG[name], []);
    const [{ now }] = editedBlocks(tr, syntaxTree(tr.startState), syntaxTree(tr.state));
    expect(tr.state.doc.lineAt(now.to).number - tr.state.doc.lineAt(now.from).number).toBeLessThan(4);
  });

});

describe("an edit on the first line of a list item", () => {
  it("re-reads the lines its new indent takes in", () => {
    // Two fewer spaces after the marker: the item's content starts at column
    // 2, so `- z` below the paragraph `q`, which both trees share, moves into
    // the item as a nested list.
    const paragraphs = nodesNamed<Depth>("Paragraph", (_state, node): Range<Depth>[] => [new Depth(depthOf(node)).range(node.from, node.to)]);
    const field = StateField.define<RangeSet<Depth>>({ create: (state) => readAll(state, paragraphs), update: (value, tr) => readAfter(value, tr, paragraphs) });
    const state = parsedState("-   a\n\n    q\n\n  - z\n", [field]);
    const { state: after } = state.update({ changes: { from: 2, to: 4 } });
    expect(depths(readAll(after, paragraphs))).toEqual(["2-3 at 3", "9-10 at 3", "16-17 at 5"]);
    expect(depths(after.field(field))).toEqual(depths(readAll(after, paragraphs)));
  });
});

class Depth extends RangeValue {
  constructor(readonly depth: number) {
    super();
  }
  override eq(other: Depth): boolean {
    return other.depth === this.depth;
  }
}

function depthOf(node: { parent: unknown }): number {
  let depth = 0;
  for (let at = node.parent as { parent: unknown } | null; at; at = at.parent as { parent: unknown } | null) depth++;
  return depth;
}

function depths(set: RangeSet<Depth>): string[] {
  const found: string[] = [];
  for (const cursor = set.iter(); cursor.value; cursor.next()) found.push(`${cursor.from}-${cursor.to} at ${cursor.value.depth}`);
  return found;
}

/** Tree nodes entered by every tree walk while `run` runs. */
function countEntered(run: () => void): number {
  type Iterate = (this: unknown, spec: { enter: (node: unknown) => unknown; [key: string]: unknown }) => void;
  const proto = Object.getPrototypeOf(syntaxTree(EditorState.create({}))) as { iterate: Iterate };
  const iterate = proto.iterate;
  let entered = 0;
  proto.iterate = function (spec) {
    const enter = spec.enter;
    return iterate.call(this, { ...spec, enter: (node: unknown) => (entered++, enter(node)) });
  };
  try {
    run();
  } finally {
    proto.iterate = iterate;
  }
  return entered;
}
