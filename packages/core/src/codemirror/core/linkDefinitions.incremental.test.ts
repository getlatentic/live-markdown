/**
 * The link definitions kept up to date edit by edit are the ones a fresh read
 * of the document gives, after any run of edits.
 */
import { ParseContext, ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState, RangeSet } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { tableField } from "../table/tableField";
import { definedLabels, linkDefinitions } from "./linkResolution";
import { measureReads, readsAsMuch } from "./workCounters";
import { fuzzCases, parsed, parsedState, randomDefinitionEdit, SAMPLES, seeded } from "./randomEdits";

const definedIn = (sample: string): string => `${sample}
See [one] and [Two words] and [three].

[one]: https://example.com/1
> [two   WORDS]: /two

- [three]: </three> "title"

\`\`\`
[four]: not-a-definition
\`\`\`
`;

const DEFINED = definedIn(SAMPLES.SAMPLE);

const edit = randomDefinitionEdit;

const labels = (state: EditorState): string[] => [...state.field(linkDefinitions).labels].sort();

describe("link definitions kept up to date by the blocks around each edit", () => {
  it("are read from the document's block containers only", () => {
    expect(labels(parsedState(DEFINED, [linkDefinitions]))).toEqual(["one", "three", "two words"]);
  });

  it.each(fuzzCases(16))("match a fresh read after every one of 400 random edits (%s, seed %i)", (sample, seed) => {
    const random = seeded(seed);
    let state = parsedState(definedIn(SAMPLES[sample]), [linkDefinitions]);
    for (let step = 0; step < 400; step++) {
      const spec = edit(state, random);
      state = parsed(state.update(spec).state);
      state = state.update({}).state;
      const fresh = parsedState(state.doc.toString(), [linkDefinitions]);
      expect(labels(state), `${sample}, seed ${seed}, step ${step}: ${JSON.stringify(spec.changes)}\n${state.doc.toString()}`).toEqual(labels(fresh));
    }
  });

  it.each([
    ["a corrected definition pasted over the only one", "See [a].\n\n[a]: /old\n", "[a]: /old", "[a]: /new"],
    ["one of two definitions of a label replaced", "See [a].\n\n[a]: /1\n[a]: /2\n", "[a]: /2", "zz"],
    ["a definition replaced by one of another label", "See [a].\n\n[a]: /1\n[a]: /2\n", "[a]: /2", "[b]: /3"],
  ])("match a fresh read after %s", (_name, doc, replaced, insert) => {
    const from = doc.indexOf(replaced);
    const state = parsed(parsedState(doc, [linkDefinitions]).update({ changes: { from, to: from + replaced.length, insert } }).state);
    expect(labels(state)).toEqual(labels(parsedState(state.doc.toString(), [linkDefinitions])));
  });

  it("keeps the same label set object while no definition changes", () => {
    const state = parsedState(DEFINED, [linkDefinitions]);
    const at = DEFINED.indexOf("See [one]");
    const after = parsed(state.update({ changes: { from: at, insert: "typing " } }).state);
    expect(after.field(linkDefinitions).labels).toBe(state.field(linkDefinitions).labels);
  });

  it("gives a new label set when a definition is added", () => {
    const state = parsedState(DEFINED, [linkDefinitions]);
    const after = parsed(state.update({ changes: { from: state.doc.length, insert: "\n[new]: /n\n" } }).state);
    expect([...after.field(linkDefinitions).labels]).toContain("new");
    expect(after.field(linkDefinitions).labels).not.toBe(state.field(linkDefinitions).labels);
  });

  it("keep every label they read while the parser lags, and hold a fresh read's once it finishes", () => {
    // One chunk of parsing per transaction, so an edit's parse stops short
    // of where the tree stood: the field keeps what it read past that point.
    // What an edit defines is read once a tree reaches past the edit.
    const doc = Array.from({ length: 60 }, (_, i) => `${DEFINED}\n[def${i}]: /d${i}\n`).join("\n");
    for (const seed of [1, 2, 3]) {
      const random = seeded(seed);
      let state = withOneChunkParses(() => EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage }), linkDefinitions] }));
      let lagging = 0;
      for (let step = 0; step < 120; step++) {
        const covered = syntaxTree(state).length;
        if (random() < 0.5 && covered < state.doc.length) ensureSyntaxTree(state, covered + 20_000, 5_000);
        const spec = random() < 0.5 ? edit(state, random) : {};
        const held = state.field(linkDefinitions).labels;
        state = withOneChunkParses(() => state.update(spec).state);
        const at = `seed ${seed}, step ${step}`;
        if (syntaxTree(state).length < state.doc.length) lagging++;
        expect(labelsInTree(state).filter((label) => held.has(label) && !state.field(linkDefinitions).labels.has(label)), at).toEqual([]);
        // Finishing the parse is a transaction with no edit.
        if (step % 8 === 7) expect(labels(parsed(state)), at).toEqual(labels(parsedState(state.doc.toString(), [linkDefinitions])));
      }
      expect(lagging).toBeGreaterThan(60);
    }
  });

  it("do not walk a long list without definitions on each key inside it", () => {
    let doc = "";
    for (let i = 0; i < 2_000; i++) doc += `- item **${i}** with \`code\`\n`;
    const state = parsedState(doc, [linkDefinitions]);
    const at = Math.floor(doc.length / 2);
    const tr = state.update({ changes: { from: at, insert: "x" } });
    syntaxTree(tr.startState);
    const entered = countEntered(() => tr.state.field(linkDefinitions));
    expect(tr.state.field(linkDefinitions).labels.size).toBe(0);
    expect(entered).toBeLessThan(100);
  });

  it("do not count every definition again on a key that changes none", () => {
    let doc = "Typing here.\n\n";
    for (let i = 0; i < 2_000; i++) doc += `[label ${i}]: /to/${i}\n`;
    const state = parsedState(doc, [linkDefinitions]);
    const tr = state.update({ changes: { from: 6, insert: "x" } });
    const steps = countCursorSteps(() => tr.state.field(linkDefinitions));
    expect(tr.state.field(linkDefinitions).labels).toBe(state.field(linkDefinitions).labels);
    expect(steps).toBeLessThan(100);
  });

  it("are read once per state that has no field", () => {
    const state = EditorState.create({ doc: DEFINED, extensions: [markdown({ base: markdownLanguage })] });
    expect(definedLabels(state)).toBe(definedLabels(state));
  });
});

/** Runs `make` with each parse step stopping after its first chunk. */
function withOneChunkParses<T>(make: () => T): T {
  const context = ParseContext.prototype as unknown as { work: Work };
  const work = context.work;
  context.work = function (_until, upto) {
    return work.call(this, () => true, upto);
  };
  try {
    return make();
  } finally {
    context.work = work;
  }
}

/** One round of parse work; CodeMirror marks the method internal. */
type Work = (this: ParseContext, until: unknown, upto?: number) => boolean;

/** The labels of every definition in the installed tree, read without the field. */
function labelsInTree(state: EditorState): string[] {
  const found = new Set<string>();
  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name !== "LinkReference") return;
      const label = node.node.getChild("LinkLabel");
      if (label) found.add(state.sliceDoc(label.from + 1, label.to - 1).trim().replace(/\s+/g, " ").toLowerCase());
    },
  });
  return [...found].sort();
}

/** Steps taken by every range set cursor while `run` runs. */
function countCursorSteps(run: () => void): number {
  type Cursor = { next(): void };
  const proto = RangeSet.prototype as unknown as { iter(this: unknown, from?: number): Cursor };
  const iter = proto.iter;
  let steps = 0;
  proto.iter = function (from) {
    const cursor = iter.call(this, from);
    const next = cursor.next.bind(cursor);
    cursor.next = () => (steps++, next());
    return cursor;
  };
  try {
    run();
  } finally {
    proto.iter = iter;
  }
  return steps;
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

describe("a key in a definition's label", () => {
  const pad = (i: number) => String(i).padStart(6, "0");
  /** Tables that refer to labels, then `count` definitions. */
  const doc = (count: number) =>
    Array.from({ length: 20 }, (_, i) => `| Ref |\n| --- |\n| [label ${pad(i)}] |\n`).join("\n") +
    "\n" +
    Array.from({ length: count }, (_, i) => `[label ${pad(i)}]: /u${pad(i)}`).join("\n") +
    "\n";

  /** What three keys in the middle definition's label read: each moves the
   *  definition to a label no other has, and back. */
  const readsForKeys = (count: number) => {
    let state = parsedState(doc(count), [linkDefinitions, tableField]);
    const at = state.doc.toString().indexOf(`[label ${pad(count >> 1)}]:`) + 2;
    return measureReads(() => {
      for (const insert of ["x", "y", ""]) {
        const changes = insert ? { from: at, insert } : { from: at, to: at + 2 };
        state = parsed(state.update({ changes }).state);
        state.field(tableField);
      }
    });
  };

  it("reads as much whatever the number of labels", () => {
    const small = readsForKeys(500);
    const large = readsForKeys(5_000);
    expect(readsAsMuch(large, small), `${JSON.stringify(large)} against ${JSON.stringify(small)}`).toBe(true);
  });
  /** A definition above `count` tables: half refer to other labels, half to
   *  none. Each key renames the definition's label. One more table above
   *  them refers to it: none, one deleted before the keys, or one kept,
   *  which each key draws again. */
  const readsAboveTables = (count: number, referring: "none" | "deleted" | "kept") => {
    const tables = Array.from({ length: count }, (_, i) => `| Ref ${pad(i)} |\n| --- |\n| ${i % 2 ? "cell" : `[other ${pad(i)}]`} |\n`).join("\n");
    const once = "| Once |\n| --- |\n| [label] |\n\n";
    let state = parsedState(`[label]: /u\n\n${referring === "none" ? "" : once}${tables}`, [linkDefinitions, tableField]);
    if (referring === "deleted") state = parsed(state.update({ changes: { from: state.doc.toString().indexOf(once), to: state.doc.toString().indexOf(once) + once.length } }).state);
    return measureReads(() => {
      for (const insert of ["x", "y", ""]) {
        const changes = insert ? { from: 2, insert } : { from: 2, to: 4 };
        state = parsed(state.update({ changes }).state);
        state.field(tableField);
      }
    });
  };

  it.each([
    ["that do not refer to it", "none"],
    ["once the only table that referred to it is deleted", "deleted"],
    ["when one table refers to it", "kept"],
  ] as const)("reads as much whatever the number of tables %s", (_name, referring) => {
    const small = readsAboveTables(200, referring);
    const large = readsAboveTables(2_000, referring);
    expect(readsAsMuch(large, small), `${JSON.stringify(large)} against ${JSON.stringify(small)}`).toBe(true);
  });
});
