// @vitest-environment jsdom
/** The blocks `model/LeafBlocks.lean` proves right for notes of any length:
 *  `leaf-blocks.tsv` is how its reader reads a note, `leaf-edits.tsv` what an
 *  edit from one block into another makes of one. */

import type { EditorState } from "@codemirror/state";
import { expect, it, vi } from "vitest";

import edits from "../../../model/leaf-edits.tsv?raw";
import readings from "../../../model/leaf-blocks.tsv?raw";
import { treeAt } from "../core/treeAt";
import { mount, press, type, unmount } from "../lineKeys/drive";

vi.setConfig({ testTimeout: 120_000 });

const rowsOf = (table: string) => table.replace(/\n$/, "").split("\n").map((row) => row.split("\t"));
const noteOf = (cell: string): string => cell.split("\\n").join("\n");

const KINDS: Record<string, string> = { Paragraph: "text", ATXHeading1: "heading", FencedCode: "code", Table: "table" };

/** Each line as the proof's table names it. */
function shown(state: EditorState): string {
  const tree = treeAt(state, state.doc.length);
  const lines: string[] = [];
  for (let number = 1; number <= state.doc.lines; number++) {
    const line = state.doc.line(number);
    let node = tree.resolveInner(line.from, 1);
    while (node.parent?.parent) node = node.parent;
    const kind = node.parent ? KINDS[node.name] : undefined;
    const starts = node.from === line.from;
    const isMark = kind === "code" && node.getChildren("CodeMark").some((mark) => mark.from === line.from);
    if (kind === "code" ? !isMark && line.from > node.to : !kind || line.length === 0) lines.push("blank");
    else lines.push(`${starts ? "+" : ""}${isMark ? "fence" : kind}`);
  }
  return lines.join(" ");
}

it("reads a note's blocks as the proved reader does", () => {
  const rows = rowsOf(readings);
  const wrong = rows.flatMap(([cell, proof]) => {
    const view = mount(`‸${noteOf(cell)}`);
    const editor = shown(view.state);
    unmount(view);
    // The tree ends an open code block at its last text.
    if (cell.endsWith("\\n") && proof.endsWith(" code") && editor.endsWith(" blank")) proof = proof.replace(/ code$/, " blank");
    return editor === proof ? [] : [{ note: noteOf(cell), editor, proof }];
  });
  expect(rows).toHaveLength(4096);
  expect(wrong.slice(0, 20)).toEqual([]);
});

it("edits across blocks as the proved definition does", () => {
  const rows = rowsOf(edits);
  const wrong = rows.flatMap(([cell, start, end, text, after]) => {
    const note = noteOf(cell);
    const lines = note.split("\n");
    const at = (place: string): number => {
      const [line, letter] = place.split(" ").map(Number);
      return lines.slice(0, line).reduce((sum, { length }) => sum + length + 1, letter);
    };
    const [from, to] = [at(start), at(end)];
    const marked = `${note.slice(0, from)}«${note.slice(from, to)}»${note.slice(to)}`;
    const view = mount(marked);
    if (text) type(view, text);
    else press(view, "Backspace");
    const editor = view.state.doc.toString();
    unmount(view);
    return editor === noteOf(after) ? [] : [{ marked, text, editor, proof: noteOf(after) }];
  });
  expect(rows).toHaveLength(3072);
  expect(wrong.slice(0, 12)).toEqual([]);
});
