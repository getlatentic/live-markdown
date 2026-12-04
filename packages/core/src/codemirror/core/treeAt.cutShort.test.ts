/**
 * A parse cut short by its time budget can install a tree that reaches the
 * end of the document and is still wrong there: Lezer finishes the line it
 * stood on and drops the block left open. A lookup must not trust such a tree
 * because of its length.
 */
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ParseContext, syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { afterEach, describe, expect, it } from "vitest";

import { docTree } from "./codeContext";
import { coveringTree, treeAt } from "./treeAt";

type Work = (this: ParseContext, until: unknown, upto?: number) => boolean;
const context = ParseContext.prototype as unknown as { work: Work };
const work = context.work;
afterEach(() => {
  context.work = work;
});

/** A state whose creation parse ran out of time after its first chunk, as on
 *  a busy machine. Only the parse a transaction runs (20 ms) is cut. */
function cutShortState(doc: string): EditorState {
  context.work = function (until, upto) {
    return work.call(this, until === 20 ? () => true : until, upto);
  };
  const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] });
  context.work = work;
  return state;
}

const ancestors = (tree: ReturnType<typeof syntaxTree>, pos: number): string[] => {
  const names: string[] = [];
  for (let node: { name: string; parent: unknown } | null = tree.resolveInner(pos, 1); node; node = node.parent as typeof node) names.push(node.name);
  return names;
};

describe("a tree cut short by its parse budget", () => {
  const doc = "> \n> after";
  const pos = doc.indexOf("after");

  it("is installed reaching the end, without the quote's last line", () => {
    const state = cutShortState(doc);
    expect(syntaxTree(state).length).toBe(doc.length);
    expect(ancestors(syntaxTree(state), pos)).not.toContain("Paragraph");
  });

  it("is not taken as covering the document", () => {
    expect(coveringTree(cutShortState(doc), doc.length)).toBeNull();
  });

  it("does not answer a lookup inside the dropped block", () => {
    expect(ancestors(treeAt(cutShortState(doc), pos), pos)).toEqual(expect.arrayContaining(["Paragraph", "Blockquote"]));
    expect(ancestors(docTree(cutShortState(doc)), pos)).toEqual(expect.arrayContaining(["Paragraph", "Blockquote"]));
  });
});

describe("the parse context coveringTree reads", () => {
  it("still has the shape it reads, so the shortcut has not silently turned off", () => {
    const state = EditorState.create({ doc: "# a\n\ntext\n", extensions: [markdown({ base: markdownLanguage })] });
    expect(coveringTree(state, state.doc.length)).toBe(syntaxTree(state));
  });
});
