// @vitest-environment jsdom
/** What `model/DrawnBlocks.lean` proves of the blocks a note draws, held to
 *  the editor: `drawn-blocks.tsv` is what its reader draws of a note, and a
 *  block that is put in anywhere is drawn beside all that was. */

import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";

import readings from "../../../model/drawn-blocks.tsv?raw";
import { formExtension, htmlExtension, mathExtension, mermaidExtension } from "../extensions";
import { blockCommands } from "../format/blockCommands";
import { putHtml } from "../html/putHtml";
import { mount, unmount } from "../lineKeys/drive";
import { putFormula } from "../math/formula";
import { computeDecorations } from "../math/mathPlugin";
import type { MathWidget } from "../math/mathWidget";
import { parsedState } from "./randomEdits";
import { treeAt } from "./treeAt";

vi.setConfig({ testTimeout: 180_000 });

const MODULES = [mathExtension, htmlExtension, mermaidExtension, formExtension];
const linesOf = (cell: string): string => cell.split("\\n").join("\n");

interface Drawn {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

function formulas(state: EditorState): Drawn[] {
  const found: Drawn[] = [];
  for (const cursor = computeDecorations(state).decorations.iter(); cursor.value; cursor.next()) {
    const { from, to } = cursor;
    const { tex, displayMode } = cursor.value.spec.widget as MathWidget;
    if (displayMode) found.push({ from, to, text: `math :${tex}` });
  }
  return found;
}

function blocks(state: EditorState): Drawn[] {
  const found: Drawn[] = [];
  const add = ({ from, to }: { from: number; to: number }, text: string) => void found.push({ from, to, text });
  for (let node = treeAt(state, state.doc.length).topNode.firstChild; node; node = node.nextSibling) {
    const source = state.sliceDoc(node.from, node.to);
    if (node.name === "HorizontalRule") add(node, "rule :");
    if (node.name === "HTMLBlock" || (node.name === "CommentBlock" && source.includes("-->"))) add(node, `html :${source}`);
    if (node.name !== "FencedCode" || node.getChildren("CodeMark").length < 2) continue;
    const [first, ...rest] = source.split("\n");
    add(node, `code ${first.replace(/^`+/, "")}:${rest.slice(0, -1).join("\n")}`);
  }
  return found;
}

/** What is drawn, from the top. A formula is drawn over all it holds. */
function drawn(state: EditorState): string[] {
  const math = formulas(state);
  const others = blocks(state).filter(({ from, to }) => !math.some((formula) => formula.from <= from && to <= formula.to));
  return [...math, ...others].sort((a, b) => a.from - b.from).map(({ text }) => text);
}

/** A drawing as the proof's table has it. A formula is without the empty
 *  lines at its ends. */
const answered = (cell: string): string => (cell.startsWith("math :") ? `math :${linesOf(cell.slice(6)).trim()}` : linesOf(cell));

const inParts = <T>(rows: readonly T[], parts: number, part: number): T[] => rows.filter((_, i) => i % parts === part);
const PARTS = 4;

describe.each(Array.from({ length: PARTS }, (_, part) => part))("part %i of the notes", (part) => {
  it("draws what the proved reader does", () => {
    const rows = readings.replace(/\n$/, "").split("\n").map((row) => row.split("\t"));
    expect(rows).toHaveLength(20736);
    const wrong = inParts(rows, PARTS, part).flatMap(([cell, ...cells]) => {
      const editor = drawn(parsedState(linesOf(cell), []));
      const proof = cells.filter((shown) => shown !== "").map(answered);
      return JSON.stringify(editor) === JSON.stringify(proof) ? [] : [{ note: linesOf(cell), editor, proof }];
    });
    expect(wrong.slice(0, 20)).toEqual([]);
  });
});

const PUT: Record<string, (view: EditorView) => boolean> = {
  diagram: blockCommands.insertDiagram,
  form: blockCommands.insertForm,
  divider: blockCommands.insertDivider,
  html: (view) => putHtml(view, "<div>\n$$\n</div>"),
  formula: (view) => putFormula(view, { tex: "p\nq", ownLine: true }),
  "formula with a fence": (view) => putFormula(view, { tex: "p\n```\nq", ownLine: true }),
};
const SOME = ["", "ab", "$$", "$$x$$", "```", "<div>", "<!-- a", "b -->", "---", "- i", "> q", "| a |\n| - |"];

describe("a block that is put in", () => {
  it.each(Object.keys(PUT))("is drawn, and so is all that was: %s", (name) => {
    let put = 0;
    const notes = SOME.flatMap((a) => SOME.flatMap((b) => SOME.map((c) => `${a}\n${b}‸\n${c}`)));
    const wrong = notes.flatMap((note) => {
      const view = mount(note, MODULES);
      const text = view.state.doc.toString();
      const before = drawn(view.state);
      const isPut = PUT[name](view);
      if (isPut) put++;
      const after = drawn(view.state);
      const doc = view.state.doc.toString();
      unmount(view);
      const isRight = isPut ? after.length === before.length + 1 && after.some((_, i) => JSON.stringify(after.filter((_, j) => j !== i)) === JSON.stringify(before)) : doc === text;
      return isRight ? [] : [{ note, doc, before, after }];
    });
    expect(wrong.length === 0 ? [] : [wrong.length, ...wrong.slice(0, 6)]).toEqual([]);
    expect(put).toBeGreaterThan(1200);
  });
});
