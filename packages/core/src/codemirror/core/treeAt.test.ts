/**
 * What `treeAt` parses, on a state whose own parse stopped after its first
 * chunk, as it does on a busy machine or in a note too large to parse at once.
 *
 * A position's answer can depend on text below it: a table header row, bold
 * closed on a later line, a fence's closing line, the items of the list
 * after the caret's. All of that is inside the top-level block holding the
 * position, and nothing past that block is, so the parse stops there.
 */
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { Language, LanguageDescription, ParseContext, ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState, type StateField } from "@codemirror/state";
import { afterEach, describe, expect, it } from "vitest";

import { treeAt } from "./treeAt";

type Work = (this: ParseContext, until: unknown, upto?: number) => boolean;
const context = ParseContext.prototype as unknown as { work: Work };
const work = context.work;
afterEach(() => {
  context.work = work;
});

const extensions = [markdown({ base: markdownLanguage })];

/** A state whose creation parse ran out of time after its first chunk. */
function cutShortState(doc: string, extra = extensions): EditorState {
  context.work = function (until, upto) {
    return work.call(this, typeof until === "number" && until < 1000 ? () => true : until, upto);
  };
  const state = EditorState.create({ doc, extensions: extra });
  context.work = work;
  return state;
}

/** How far the state's parse is known to be right. */
function parsedTo(state: EditorState): number {
  const field = (Language as unknown as { state: StateField<{ context: { treeLen: number } }> }).state;
  return state.field(field).context.treeLen;
}

type Node = { name: string; from: number; to: number; parent: Node | null; nextSibling: Node | null; getChildren(name: string): Node[] };

function ancestor(state: EditorState, pos: number, name: string): Node | null {
  for (let node: Node | null = treeAt(state, pos).resolveInner(pos, 1) as unknown as Node; node; node = node.parent) {
    if (node.name === name) return node;
  }
  return null;
}

const filler = (paragraphs: number): string => Array.from({ length: paragraphs }, (_, i) => `Paragraph ${i} of plain words.`).join("\n\n");
const below = filler(2000);

describe("treeAt answers from the whole block holding the position", () => {
  it("a table's header row, decided by the delimiter row below it", () => {
    const doc = `intro\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n${below}`;
    expect(ancestor(cutShortState(doc), doc.indexOf("a |"), "TableHeader")).not.toBeNull();
  });

  it("bold opened on the line and closed on the next", () => {
    const doc = `intro\n\nsome **bold\ntext** after\n\n${below}`;
    expect(ancestor(cutShortState(doc), doc.indexOf("bold"), "StrongEmphasis")).not.toBeNull();
  });

  it("a fence and its closing line", () => {
    const doc = `intro\n\n\`\`\`\ncode\n\`\`\`\n\n${below}`;
    const fence = ancestor(cutShortState(doc), doc.indexOf("```") + 1, "FencedCode");
    expect(fence?.getChildren("CodeMark").length).toBe(2);
  });

  it("a fence inside a list item, closed below the caret's line", () => {
    const doc = `intro\n\n- item\n\n  \`\`\`\n  code\n  \`\`\`\n\n${below}`;
    const item = ancestor(cutShortState(doc), doc.indexOf("item"), "ListItem");
    expect(item?.to).toBeGreaterThanOrEqual(doc.lastIndexOf("```") + 3);
  });

  it("every item of the list, for a list loose below the caret", () => {
    const doc = `intro\n\n- a\n- b\n\n- c\n\n${below}`;
    const list = ancestor(cutShortState(doc), doc.indexOf("a"), "BulletList");
    expect(list?.to).toBe(doc.indexOf("c") + 1);
  });

  it("the items after the caret's, for renumbering", () => {
    const doc = `intro\n\n1. a\n2. b\n3. c\n\n${below}`;
    const item = ancestor(cutShortState(doc), doc.indexOf("a"), "ListItem");
    expect(item?.nextSibling?.nextSibling?.from).toBe(doc.indexOf("3."));
  });

  it("a long list, past any first step", () => {
    const items = Array.from({ length: 3000 }, (_, i) => `- item ${i}`).join("\n");
    const doc = `intro\n\n${items}\n\n- last\n\n${below}`;
    const list = ancestor(cutShortState(doc), doc.indexOf("item 0"), "BulletList");
    expect(list?.to).toBe(doc.indexOf("- last") + "- last".length);
  });
});

describe("treeAt parses no further than the block holding the position", () => {
  const near = (doc: string) => doc.indexOf("b") + 1;

  it("whatever the length of the note below it", () => {
    const head = "intro\n\n- a\n- b\n- c\n\n";
    const short = cutShortState(head + filler(2000));
    const long = cutShortState(head + filler(20000));
    treeAt(short, near(head));
    treeAt(long, near(head));
    expect(parsedTo(long)).toBe(parsedTo(short));
    expect(parsedTo(long)).toBeLessThan(head.length + 2048);
  });
});

describe("treeAt with a fenced language that never loads", () => {
  const never = LanguageDescription.of({ name: "Never", alias: ["never"], load: () => new Promise(() => {}) });

  it("does no parsing on an unchanged state", () => {
    const doc = `\`\`\`never\nx\n\`\`\`\n\n${filler(2000)}`;
    const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, codeLanguages: [never] })] });
    ensureSyntaxTree(state, doc.length, Infinity);
    let parses = 0;
    context.work = function (until, upto) {
      parses++;
      return work.call(this, until, upto);
    };
    for (const pos of [3, doc.length >> 1, doc.length - 3]) treeAt(state, pos);
    expect(parses).toBe(0);
    expect(treeAt(state, doc.length - 3)).toBe(syntaxTreeOf(state));
  });
});

/** The parse context's tree, which `treeAt` hands back once it covers. */
function syntaxTreeOf(state: EditorState): ReturnType<typeof syntaxTree> {
  const field = (Language as unknown as { state: StateField<{ context: { tree: ReturnType<typeof syntaxTree> } }> }).state;
  return state.field(field).context.tree;
}
