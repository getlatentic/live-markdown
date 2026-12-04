import { syntaxTree } from "@codemirror/language";
import { describe, expect, it } from "vitest";

import { parsedState, SAMPLE, seeded } from "./randomEdits";
import { visitRange } from "./visitRange";
import { measureReads, readsAsMuch } from "./workCounters";

type Tree = ReturnType<typeof syntaxTree>;
type Visit = (tree: Tree, from: number, to: number, enter: (node: { name: string; from: number; to: number }) => boolean | void) => void;

const iterate: Visit = (tree, from, to, enter) => tree.iterate({ from, to, enter });

/** What a walk enters, where `skip` names the nodes whose children it skips. */
function entered(visit: Visit, tree: Tree, from: number, to: number, skip: string): string[] {
  const rows: string[] = [];
  visit(tree, from, to, (node) => {
    rows.push(`${node.name} ${node.from}-${node.to}`);
    return node.name === skip ? false : undefined;
  });
  return rows;
}

const pad = (i: number) => String(i).padStart(6, "0");
const paragraph = (lines: number) => Array.from({ length: lines }, (_, i) => `line ${pad(i)} of one *long* paragraph with a [link](u${pad(i)}) and \`code\``).join("\n");

describe("visitRange", () => {
  const doc = `${SAMPLE}\n> quoted *a* and **b**\n> - item [x](y)\n\n${paragraph(40)}\n`;
  const tree = syntaxTree(parsedState(doc, []));

  it("enters what Tree.iterate enters, in its order, for any range", () => {
    const random = seeded(7);
    for (let round = 0; round < 400; round++) {
      const a = Math.floor(random() * (doc.length + 1));
      const b = Math.floor(random() * (doc.length + 1));
      const [from, to] = a <= b ? [a, b] : [b, a];
      const skip = ["", "Emphasis", "Paragraph", "Blockquote", "Link"][round % 5];
      expect(entered(visitRange, tree, from, to, skip), `${from}-${to} skipping ${skip}`).toEqual(entered(iterate, tree, from, to, skip));
    }
  });

  it("enters what Tree.iterate enters at the document's edges", () => {
    for (const [from, to] of [[0, 0], [0, doc.length], [doc.length, doc.length]]) {
      expect(entered(visitRange, tree, from, to, "")).toEqual(entered(iterate, tree, from, to, ""));
    }
  });

  it("steps through a few lines of a long paragraph as much whatever its length", () => {
    const steps = (lines: number) => {
      const text = paragraph(lines);
      const tree = syntaxTree(parsedState(text, []));
      const from = text.length >> 1;
      return measureReads(() => visitRange(tree, from, from + 3_000, () => undefined));
    };
    const small = steps(500);
    const large = steps(5_000);
    expect(readsAsMuch(large, small), `${JSON.stringify(large)} vs ${JSON.stringify(small)}`).toBe(true);
  });

  it("is the walk the guard above tells apart: Tree.iterate grows with the paragraph", () => {
    const steps = (lines: number) => {
      const text = paragraph(lines);
      const tree = syntaxTree(parsedState(text, []));
      const from = text.length >> 1;
      return measureReads(() => tree.iterate({ from, to: from + 3_000, enter: () => undefined }));
    };
    expect(readsAsMuch(steps(5_000), steps(500))).toBe(false);
  });
});
