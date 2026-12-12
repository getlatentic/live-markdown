import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { editorDialect } from "../editorDialect";
import { numberAfterPrevious } from "./itemNumbers";

const DOC = "1. a\n2. b\n2. c\n3. d\n";

function stateOf(doc: string) {
  return EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [...editorDialect] })] });
}

function applied(state: EditorState, changes: ReturnType<typeof numberAfterPrevious>): string {
  return state.update({ changes }).state.doc.toString();
}

describe("numberAfterPrevious", () => {
  const state = stateOf(DOC);
  const b = DOC.indexOf("2. b");

  it("moves the items below up as far as they would repeat a number", () => {
    const tree = ensureSyntaxTree(state, state.doc.length, 5000)!;
    expect(applied(state, numberAfterPrevious(state, tree, [b], new Map(), () => true))).toBe("1. a\n2. b\n3. c\n4. d\n");
  });
});
