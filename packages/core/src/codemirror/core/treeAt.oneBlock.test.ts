/** The parse behind a lookup stops once a later block has started, and
 *  answers as a parse of the whole note does. */
import { ensureSyntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { editorDialect } from "../editorDialect";
import { SAMPLES } from "./randomEdits";
import { treeAt } from "./treeAt";

type Tree = ReturnType<typeof treeAt>;

const extensions = markdown({ base: markdownLanguage, extensions: [...editorDialect] });

/** A note none of which is parsed: `create` parses its first few thousand
 *  characters, so the text goes in after them. */
function unparsed(doc: string): { state: EditorState; from: number } {
  const lead = "Lead.\n\n".repeat(700);
  return { state: EditorState.create({ doc: lead + doc, extensions }), from: lead.length };
}

const blocksAt = (tree: Tree, pos: number, side: -1 | 1): string => {
  const names: string[] = [];
  for (let node: { name: string; from: number; to: number; parent: unknown } | null = tree.resolveInner(pos, side); node; node = node.parent as typeof node) {
    if (node.parent) names.push(`${node.name} ${node.from}-${node.to}`);
  }
  return names.join(" < ");
};

const TAIL = "\n\n" + "A paragraph after it.\n\n".repeat(400);
const LONG_LIST = `${Array.from({ length: 150 }, (_, i) => `- item ${i}\n\n  more of it`).join("\n\n")}`;
const NOTES: Record<string, string> = {
  ...SAMPLES,
  "a loose list": LONG_LIST,
  "a list with an empty line past the first reach": `- a\n${"\n".repeat(3000)}  still a`,
  "an unclosed fence": `\`\`\`\n${"code\n".repeat(600)}`,
  "a long table": `| a | b |\n| - | - |\n${"| 1 | 2 |\n".repeat(400)}`,
  "a style closed far below": `**bold\n${"on and on\n".repeat(300)}end**`,
};

describe("a lookup in a note not parsed yet", () => {
  it.each(Object.entries(NOTES))("answers in %s as a parse of the whole note does", (_name, note) => {
    const doc = note + TAIL;
    const { state: base, from } = unparsed(doc);
    const whole = ensureSyntaxTree(base, base.doc.length, Infinity)!;
    const wrong: string[] = [];
    const step = Math.max(1, Math.floor(note.length / 60));
    for (let at = 0; at <= note.length; at += step) {
      const pos = from + at;
      const { state } = unparsed(doc);
      const tree = treeAt(state, pos);
      for (const side of [-1, 1] as const) {
        const [is, was] = [blocksAt(tree, pos, side), blocksAt(whole, pos, side)];
        if (is !== was) wrong.push(`${at} ${side}: ${is}, whole note: ${was}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("parses the block, not the note", () => {
    const parsed = (paragraphs: number) => {
      const { state, from } = unparsed("Some words in it.\n\n".repeat(paragraphs));
      return treeAt(state, from + 5).length;
    };
    expect(parsed(50_000)).toBe(parsed(2_000));
    expect(parsed(50_000)).toBeLessThan(10_000);
  });
});
