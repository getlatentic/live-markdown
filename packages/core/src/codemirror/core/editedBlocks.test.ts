/**
 * A key inside one long block costs what the block's neighbourhood costs, not
 * what the block costs: a list, a quote or a paragraph can be the whole
 * document.
 */
import { syntaxTree } from "@codemirror/language";
import { type ChangeSet, type EditorState, type Range, RangeValue, StateField, type RangeSet } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { editedBlocks } from "./editedBlocks";
import { type ParseBudget, withParseBudget } from "./parseBudget";
import { parsed, parsedState, seeded } from "./randomEdits";
import { measureReads, readsAsMuch, type Reads } from "./workCounters";
import { nodesNamed, readAfter, readAll } from "./treeRanges";
import { treeEdits } from "./treeEdits";

class Mark extends RangeValue {}

const fences = nodesNamed<Mark>("FencedCode", (_state, node): Range<Mark>[] => [new Mark().range(node.from, node.to)]);
const fenceField = StateField.define<RangeSet<Mark>>({ create: (state) => readAll(state, fences), update: (value, tr) => readAfter(value, tr, fences), provide: () => treeEdits });

function repeated(line: (i: number) => string, count: number): string {
  let doc = "";
  for (let i = 0; i < count; i++) doc += line(i) + "\n";
  return doc;
}

const LONG = {
  list: (n: number) => repeated((i) => `- item **${pad(i)}** with \`code\``, n),
  "nested list": (n: number) => "- top\n" + repeated((i) => `  - item ${pad(i)} with *some* text`, n),
  quote: (n: number) => repeated((i) => `> quoted paragraph ${pad(i)} with *emphasis*\n>`, n),
  "list in a quote": (n: number) => repeated((i) => `> - quoted item ${pad(i)}`, n),
  paragraph: (n: number) => repeated((i) => `line ${pad(i)} of one paragraph with *emphasis*`, n),
};

/** `i`, always as wide, so every length of a block has lines as long. */
const pad = (i: number) => String(i).padStart(6, "0");

/** A key typed at the end of the line in the middle of `doc`. The state
 *  after it is built, and its fields read, on the first `tr.state`. */
function keyInTheMiddle(doc: string, extensions = [fenceField]) {
  const state = parsedState(doc, extensions);
  const middle = state.doc.lineAt(Math.floor(doc.length / 2));
  return state.update({ changes: { from: middle.to, insert: "x" } });
}

/** What the fields read for a key in the middle of `doc`, the parse that
 *  settles the tree included. */
function readsForKey(doc: string, budget: ParseBudget): Reads {
  const tr = keyInTheMiddle(doc);
  return withParseBudget(budget, () => measureReads(() => parsed(tr.state).field(fenceField)));
}

describe.each(Object.entries(LONG))("a key in the middle of a long %s", (_name, build) => {
  it.each([
    ["that keeps up", "never runs out"],
    ["cut short", "one chunk per transaction"],
  ] as const)("reads as much whatever the block's length, with a parse %s", (_parse, budget) => {
    const small = readsForKey(build(2_000), budget);
    const large = readsForKey(build(20_000), budget);
    expect(readsAsMuch(large, small), `${JSON.stringify(large)} against ${JSON.stringify(small)}`).toBe(true);
  });

  it("keeps the ranges a fresh read gives", () => {
    const { state } = keyInTheMiddle(build(2_000));
    expect(state.field(fenceField).size).toBe(readAll(state, fences).size);
  });
});

describe("the span of a key in a container", () => {
  it.each(["list", "nested list", "quote", "list in a quote"] as const)("in a long %s is a few lines", (name) => {
    const tr = keyInTheMiddle(LONG[name](2_000), []);
    const [{ now }] = editedBlocks(tr.changes, tr.state.doc, syntaxTree(tr.startState), syntaxTree(tr.state));
    expect(tr.state.doc.lineAt(now.to).number - tr.state.doc.lineAt(now.from).number).toBeLessThan(6);
  });

});

describe("the span of a key on the first line of a long list", () => {
  const lines = (tr: { changes: ChangeSet; state: EditorState; startState: EditorState }) => {
    const [{ now }] = editedBlocks(tr.changes, tr.state.doc, syntaxTree(tr.startState), syntaxTree(tr.state));
    return tr.state.doc.lineAt(now.to).number - tr.state.doc.lineAt(now.from).number;
  };
  const keyAt = (at: (state: ReturnType<typeof parsedState>) => number, insert = "x") => {
    const state = parsedState(LONG.list(2_000), []);
    return state.update({ changes: { from: at(state), insert } });
  };

  it("in the first item's text is a few lines", () => {
    expect(lines(keyAt((state) => state.doc.line(1).to))).toBeLessThan(6);
  });

  it("taking the first item's marker is a few lines: the items after it read as they did", () => {
    const state = parsedState(LONG.list(2_000), []);
    const tr = state.update({ changes: { from: 0, to: 2 } });
    expect(lines(tr)).toBeLessThan(6);
  });

  it("opening a fence above the list is the whole list: it is code now", () => {
    expect(lines(keyAt(() => 0, "```\n"))).toBeGreaterThan(1_999);
  });
});

describe("an edit on the first line of a list item", () => {
  it("re-reads the lines its new indent takes in", () => {
    // Two fewer spaces after the marker: the item's content starts at column
    // 2, so `- z` below the paragraph `q`, which both trees share, moves into
    // the item as a nested list.
    const paragraphs = nodesNamed<Depth>("Paragraph", (_state, node): Range<Depth>[] => [new Depth(depthOf(node)).range(node.from, node.to)]);
    const field = StateField.define<RangeSet<Depth>>({ create: (state) => readAll(state, paragraphs), update: (value, tr) => readAfter(value, tr, paragraphs), provide: () => treeEdits });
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

describe("one change with an edit in each of many blocks", () => {
  // Taking the heading line off each paragraph leaves no block start shared
  // above any edit: each edit's span reaches back to the note's start. The
  // blocks are read once for all the edits, not once for each.
  const steps = (groups: number) => {
    const before = parsedState("# h\np\n\n".repeat(groups), []);
    const changes = before.changes(Array.from({ length: groups }, (_, i) => ({ from: i * 7, to: i * 7 + 4 })));
    const after = parsed(before.update({ changes }).state);
    return measureReads(() => editedBlocks(changes, after.doc, syntaxTree(before), syntaxTree(after))).treeSteps;
  };

  it("reads the blocks in proportion to their number", () => {
    expect(steps(4000)).toBeLessThan(steps(400) * 10 * 2);
  });
});

describe("random edits to the first items of a list", () => {
  const paragraphs = nodesNamed<Depth>("Paragraph", (_state, node): Range<Depth>[] => [new Depth(depthOf(node)).range(node.from, node.to)]);
  const field = StateField.define<RangeSet<Depth>>({ create: (state) => readAll(state, paragraphs), update: (value, tr) => readAfter(value, tr, paragraphs), provide: () => treeEdits });
  const bulletLists = nodesNamed<Depth>("BulletList", (_state, node): Range<Depth>[] => [new Depth(depthOf(node)).range(node.from, node.to)]);
  const listField = StateField.define<RangeSet<Depth>>({ create: (state) => readAll(state, bulletLists), update: (value, tr) => readAfter(value, tr, bulletLists), provide: () => treeEdits });
  const DOCS = ["- a\n- b\n- c\n- d\n", "2. a\n3. b\n4. c\n5. d\n", "-\n- b\n  - c\n- d\n", "- a\n\n- b\n\n  more\n- c\n", "> - a\n> - b\n> - c\n", "- a\n  - b\n  - c\n- d\n", "1. a\n1. b\n1. c\n", "- \n  a\n- b\n- c\n", "1. \n2. b\n   - c\n3. d\n", "> - \n>   a\n> - b\n", ">\n> - a\n> - b\n", "- - \n  - a\n- b\n"];
  const PIECES = ["", "- ", "\n", "\n\n", " ", "  ", "    ", "1. ", "* ", "x", "> ", "-", "text\n", "---\n", "    code\n"];

  it("leave the paragraphs and lists a fresh read gives", () => {
    for (let seed = 1; seed <= 800; seed++) {
      const random = seeded(seed);
      let state = parsedState(DOCS[seed % DOCS.length], [field, listField]);
      for (let step = 0; step < 4; step++) {
        // Edits at the start of the document and the first lines, where the list opens.
        const head = state.doc.line(Math.min(state.doc.lines, 1 + Math.floor(random() * 3)));
        const from = head.from + Math.floor(random() * (head.length + 1));
        const to = Math.min(state.doc.length, from + Math.floor(random() * 5));
        const insert = PIECES[Math.floor(random() * PIECES.length)];
        state = parsed(state.update({ changes: { from, to, insert } }).state);
        const at = `seed ${seed} step ${step}: ${JSON.stringify(state.doc.toString())}`;
        expect(depths(state.field(field)), at).toEqual(depths(readAll(state, paragraphs)));
        expect(depths(state.field(listField)), at).toEqual(depths(readAll(state, bulletLists)));
      }
    }
  });
});
