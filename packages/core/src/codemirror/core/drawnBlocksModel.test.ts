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
import { htmlBlocks } from "../html/htmlBlocks";
import { htmlProblem } from "../html/htmlText";
import { putHtml } from "../html/putHtml";
import { mount, unmount } from "../lineKeys/drive";
import { putFormula } from "../math/formula";
import { mathPlugin } from "../math/mathPlugin";
import type { MathWidget } from "../math/mathWidget";
import { parsedState } from "./randomEdits";
import { drawnBlocks } from "./drawnBlocks";
import { treeAt } from "./treeAt";

vi.setConfig({ testTimeout: 180_000 });

const MODULES = [mathExtension, htmlExtension, mermaidExtension, formExtension];
const DRAWING = MODULES.flatMap(({ extensions }) => extensions ?? []);
const linesOf = (cell: string): string => cell.split("\\n").join("\n");

interface Drawn {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

function formulas(state: EditorState): Drawn[] {
  const found: Drawn[] = [];
  for (const cursor = state.field(mathPlugin).decorations.iter(); cursor.value; cursor.next()) {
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

/** Where HTML on several lines is drawn, and where the reader says it can be. */
function htmlOn(state: EditorState): { drawn: string[]; wanted: string[] } {
  const seen: string[] = [];
  state.field(htmlBlocks).decorations.between(0, state.doc.length, (from, to) => void seen.push(state.sliceDoc(from, to)));
  const wanted = blocks(state).flatMap(({ text }) => (text.startsWith("html :") ? [text.slice(6)] : []));
  return { drawn: seen, wanted: wanted.filter((html) => html.includes("\n") && !/^<[/!]/.test(html) && htmlProblem(html) === null) };
}

/** How many blocks stand as drawings, and not as text. Tables are left out:
 *  rows right under an item are a table once a block parts them from it. */
function drawings(state: EditorState): number {
  let count = 0;
  for (const kind of state.facet(drawnBlocks)) kind(state).between(0, state.doc.length, (from, _to, { spec }) => {
      if ((spec.block === true || spec.widget?.displayMode === true) && state.sliceDoc(from, from + 1) !== "|") count++;
    });
  return count;
}

/** What is drawn, from the top. A formula is drawn over all it holds. */
function found(state: EditorState): Drawn[] {
  const math = formulas(state);
  const others = blocks(state).filter(({ from, to }) => !math.some((formula) => formula.from <= from && to <= formula.to));
  return [...math, ...others].sort((a, b) => a.from - b.from);
}

const drawn = (state: EditorState): string[] => found(state).map(({ text }) => text);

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
      const state = parsedState(linesOf(cell), DRAWING);
      const editor = drawn(state);
      const html = htmlOn(state);
      const proof = cells.filter((shown) => shown !== "").map(answered);
      return JSON.stringify([editor, html.drawn]) === JSON.stringify([proof, html.wanted]) ? [] : [{ note: linesOf(cell), editor, proof, html }];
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

const same = (a: readonly string[], b: readonly string[]): boolean => JSON.stringify(a) === JSON.stringify(b);

/** What the block at `at` of what is drawn changes into, and goes. */
function othersStay(view: EditorView, at: number, others: readonly string[]): boolean {
  const { from, to } = found(view.state)[at];
  view.dispatch({ changes: { from, to, insert: "```js\nz\n```" } });
  const changed = drawn(view.state);
  view.dispatch({ changes: { from, to: from + "```js\nz\n```".length } });
  return same(changed, [...others.slice(0, at), "code js:z", ...others.slice(at)]) && same(drawn(view.state), others);
}

describe("a block that is put in", () => {
  it.each(Object.keys(PUT))("is drawn, can be changed and taken out, and all that was is drawn still: %s", async (name) => {
    let put = 0;
    const wrong: object[] = [];
    const notes = SOME.flatMap((a) => SOME.flatMap((b) => SOME.map((c) => `${a}\n${b}‸\n${c}`)));
    for (const [number, note] of notes.entries()) {
      // Drawings leave timers, which would pile up.
      if (number % 50 === 0) await new Promise((resume) => setTimeout(resume, 0));
      const view = mount(note, MODULES);
      const text = view.state.doc.toString();
      const before = drawn(view.state);
      // With the caret in it a block shows as text.
      view.dispatch({ selection: { anchor: 0 } });
      const drawingsBefore = drawings(view.state);
      view.dispatch({ selection: { anchor: note.indexOf("‸") } });
      const isPut = PUT[name](view);
      if (isPut) put++;
      view.dispatch({ selection: { anchor: 0 } });
      const doc = view.state.doc.toString();
      const after = drawn(view.state);
      const at = after.findIndex((_, i) => same([...after.slice(0, i), ...after.slice(i + 1)], before));
      const isDrawn = drawings(view.state) === drawingsBefore + (name === "divider" ? 0 : 1);
      const isRight = isPut ? after.length === before.length + 1 && at >= 0 && isDrawn && othersStay(view, at, before) : doc === text;
      unmount(view);
      if (!isRight) wrong.push({ note, doc, before, after, isDrawn });
    }
    expect(wrong.length === 0 ? [] : [wrong.length, ...wrong.slice(0, 6)]).toEqual([]);
    expect(put).toBeGreaterThan(1200);
  });
});
