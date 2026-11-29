/**
 * The link definitions kept up to date edit by edit are the ones a fresh read
 * of the document gives, after any run of edits.
 */
import type { EditorState, TransactionSpec } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { linkDefinitions } from "./linkResolution";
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
});
