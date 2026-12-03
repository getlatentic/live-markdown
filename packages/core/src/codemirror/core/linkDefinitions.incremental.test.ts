/**
 * The link definitions kept up to date edit by edit are the ones a fresh read
 * of the document gives, after any run of edits.
 */
import { ParseContext, ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { definedLabels, linkDefinitions } from "./linkResolution";
import { parsed, parsedState, randomEdit, SAMPLE, seeded } from "./randomEdits";

const DEFINED = `${SAMPLE}
See [one] and [Two words] and [three].

[one]: https://example.com/1
> [two   WORDS]: /two

- [three]: </three> "title"

\`\`\`
[four]: not-a-definition
\`\`\`
`;

/** Pieces that make, break or rename a definition. */
const DEFINITION_PIECES = ["[x]: /x\n", "[", "]", ": ", "[One]: /o\n", "\n\n[y]: y\n"];

function edit(state: EditorState, random: () => number): TransactionSpec {
  if (random() < 0.3) {
    const from = Math.floor(random() * (state.doc.length + 1));
    return { changes: { from, insert: DEFINITION_PIECES[Math.floor(random() * DEFINITION_PIECES.length)] } };
  }
  return randomEdit(state, random);
}

const labels = (state: EditorState): string[] => [...state.field(linkDefinitions).labels].sort();

describe("link definitions kept up to date by the blocks around each edit", () => {
  it("are read from the document's block containers only", () => {
    expect(labels(parsedState(DEFINED, [linkDefinitions]))).toEqual(["one", "three", "two words"]);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])("match a fresh read after every one of 400 random edits (seed %i)", (seed) => {
    const random = seeded(seed);
    let state = parsedState(DEFINED, [linkDefinitions]);
    for (let step = 0; step < 400; step++) {
      const spec = edit(state, random);
      state = parsed(state.update(spec).state);
      state = state.update({}).state;
      const fresh = parsedState(state.doc.toString(), [linkDefinitions]);
      expect(labels(state), `seed ${seed}, step ${step}: ${JSON.stringify(spec.changes)}\n${state.doc.toString()}`).toEqual(labels(fresh));
    }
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

  it("hold every label the tree has while the parser lags, and a fresh read's once it finishes", () => {
    // One chunk of parsing per transaction, so an edit's parse stops short
    // of where the tree stood: the field keeps what it read past that point.
    const doc = Array.from({ length: 60 }, (_, i) => `${DEFINED}\n[def${i}]: /d${i}\n`).join("\n");
    for (const seed of [1, 2, 3]) {
      const random = seeded(seed);
      let state = withOneChunkParses(() => EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage }), linkDefinitions] }));
      let lagging = 0;
      for (let step = 0; step < 120; step++) {
        const covered = syntaxTree(state).length;
        if (random() < 0.5 && covered < state.doc.length) ensureSyntaxTree(state, covered + 20_000, 5_000);
        const spec = random() < 0.5 ? edit(state, random) : {};
        state = withOneChunkParses(() => state.update(spec).state);
        const at = `seed ${seed}, step ${step}`;
        if (syntaxTree(state).length < state.doc.length) lagging++;
        expect(labelsInTree(state).filter((label) => !state.field(linkDefinitions).labels.has(label)), at).toEqual([]);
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
