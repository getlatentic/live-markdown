import { markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import type { MarkdownParser } from "@lezer/markdown";
import { describe, expect, it } from "vitest";

import { editorDialect } from "../editorDialect";
import { editedBlocks } from "./editedBlocks";

const parser = (markdownLanguage.parser as MarkdownParser).configure([...editorDialect]);

/** The tree of `doc` parsed only as far as `stop`, as a lazy parse leaves it. */
function parsedTo(doc: string, stop: number) {
  const parse = parser.startParse(doc);
  parse.stopAt(stop);
  for (;;) {
    const tree = parse.advance();
    if (tree) return tree;
  }
}

describe("editedBlocks", () => {
  const doc = Array.from({ length: 2000 }, (_, i) => `${i + 1}. item`).join("\n");
  const state = EditorState.create({ doc });
  const changes = Array.from({ length: 2000 }, (_, i) => ({ from: state.doc.line(i + 1).from, insert: "1" }));
  const tr = state.update({ changes });

  it("gives one part for edits inside one block", () => {
    const parts = editedBlocks(tr, parser.parse(doc), parser.parse(tr.state.doc.toString()));
    expect(parts).toHaveLength(1);
  });

  it("gives one part for edits past what is parsed", () => {
    const after = parsedTo(tr.state.doc.toString(), 5000);
    expect(after.length).toBeLessThan(tr.state.doc.length / 2);
    const parts = editedBlocks(tr, parsedTo(doc, 200), after);
    expect(parts).toHaveLength(1);
    expect(parts[0].now).toEqual({ from: 0, to: after.length });
  });
});
