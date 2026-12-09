import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import type { MarkdownParser } from "@lezer/markdown";
import { describe, expect, it } from "vitest";

import { editorDialect } from "../editorDialect";
import { numberAfterPrevious } from "./itemNumbers";

const DOC = "1. a\n2. b\n2. c\n3. d\n";

function stateOf(doc: string) {
  return EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [...editorDialect] })] });
}

/** The tree of `state` parsed only as far as `stop`. */
function parsedTo(state: EditorState, stop: number): ReturnType<typeof syntaxTree> {
  const parse = (markdownLanguage.parser as MarkdownParser).configure([...editorDialect]).startParse(state.doc.toString());
  parse.stopAt(stop);
  for (;;) {
    const tree = parse.advance();
    if (tree) return tree;
  }
}

function applied(state: EditorState, changes: ReturnType<typeof numberAfterPrevious>): string {
  return state.update({ changes }).state.doc.toString();
}

describe("numberAfterPrevious", () => {
  const state = stateOf(DOC);
  const b = DOC.indexOf("2. b");

  it("moves the items below up as far as they would repeat a number", () => {
    const tree = ensureSyntaxTree(state, state.doc.length, 5000)!;
    expect(applied(state, numberAfterPrevious(state, tree, [b]))).toBe("1. a\n2. b\n3. c\n4. d\n");
  });

  it("numbers a list the parse has closed, though it stopped before the end", () => {
    const doc = `${DOC}\n# after\n\n${"text\n\n".repeat(200)}`;
    const long = stateOf(doc);
    const tree = parsedTo(long, doc.indexOf("# after") + 20);
    expect(tree.length).toBeLessThan(long.doc.length);
    expect(applied(long, numberAfterPrevious(long, tree, [b]))).toBe(doc.replace("2. c\n3. d", "3. c\n4. d"));
  });

  it("leaves a list the parse stopped inside", () => {
    const tree = parsedTo(state, DOC.indexOf("2. c"));
    expect(tree.length).toBeLessThan(state.doc.length);
    expect(numberAfterPrevious(state, tree, [b])).toEqual([]);
  });

  it("numbers a sub-list the parse has closed inside a list it stopped in", () => {
    const doc = `1. a\n   1. b\n   1. c\n2. e\n${"3. x\n".repeat(200)}`;
    const long = stateOf(doc);
    const c = doc.indexOf("1. c");
    const tree = parsedTo(long, doc.indexOf("2. e") + 10);
    expect(tree.length).toBeLessThan(long.doc.length);
    expect(applied(long, numberAfterPrevious(long, tree, [c]))).toBe(doc.replace("1. c", "2. c"));
  });
});
