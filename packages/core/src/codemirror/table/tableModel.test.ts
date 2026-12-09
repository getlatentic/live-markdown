// @vitest-environment jsdom
import { syntaxTree } from "@codemirror/language";
import { type EditorState } from "@codemirror/state";
import { afterEach, describe, expect, it } from "vitest";

import { destroyEditors, makeEditor } from "../core/editorTestHarness";
import { readTable, type TableData, type TableModel } from "./tableModel";

/** Every table model produced across the document, in order. */
function parseAllTables(doc: string): TableModel[] {
  const view = makeEditor(doc, 0);
  const state: EditorState = view.state;
  const models: TableModel[] = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === "Table") {
        const model = readTable(state, node.node);
        if (model) models.push(model);
      }
    },
  });
  return models;
}

/** Cell HTML + alignments, dropping each cell's source range — for content
 *  assertions that don't care about offsets. */
function content(data: TableData) {
  return {
    header: data.header.map((c) => c.html),
    rows: data.rows.map((r) => r.map((c) => c.html)),
    alignments: data.alignments,
  };
}

/** The first table's content (cell HTML + alignments), the common case. */
function parseFirstTable(doc: string) {
  const data = parseAllTables(doc)[0]?.data;
  return data ? content(data) : null;
}

describe("parseTableNode", () => {
  afterEach(destroyEditors);

  it("parses header, rows, and default (null) alignments", () => {
    expect(parseFirstTable("| A | B |\n| --- | --- |\n| 1 | 2 |")).toEqual({
      header: ["A", "B"],
      rows: [["1", "2"]],
      alignments: [null, null],
    });
  });

  it("reads :--, :-:, --: as left / center / right", () => {
    expect(parseFirstTable("| A | B | C |\n| :-- | :-: | --: |\n| 1 | 2 | 3 |")?.alignments).toEqual([
      "left",
      "center",
      "right",
    ]);
  });

  it("keeps an escaped pipe inside one cell instead of splitting the column", () => {
    // Rendered as a literal `|` (the Escape rule hides the backslash, as in
    // body text) — still one cell, never a column split.
    expect(parseFirstTable("| A | B |\n| --- | --- |\n| x \\| y | z |")?.rows).toEqual([
      ["x | y", "z"],
    ]);
  });

  it("reads a line written without pipes as a row where a row with pipes follows it", () => {
    // GitHub renders `x` as a body row with one cell filled: only an empty
    // line, or another block, ends a table.
    expect(parseFirstTable("| A | B |\n| --- | --- |\nx\n| y | z |")?.rows).toEqual([["x"], ["y", "z"]]);
  });

  it("leaves the lines after its last row with pipes to the text", () => {
    // GitHub makes a row of the sentence too. It is the line being typed
    // under a table: as a row it would go into the drawn table with the
    // caret, a letter at a time.
    const data = parseFirstTable(
      "| A | B |\n| --- | --- |\n| 1 | 2 |\nThis sentence follows with no blank line.",
    );
    expect(data?.rows).toEqual([["1", "2"]]);
  });

  it("passes a cell's literal <br> markup through to the renderer", () => {
    expect(parseFirstTable("| # | Topic |\n|---|-------|\n| 1 | a<br>b<br>c |")?.rows).toEqual([
      ["1", "a<br>b<br>c"],
    ]);
  });

  it("inline-renders cell markdown (bold, code, link) into HTML", () => {
    const data = parseFirstTable("| **H** | x |\n| --- | --- |\n| `c` | [t](u) |");
    expect(data?.header).toEqual(['<span class="cm-strong">H</span>', "x"]);
    expect(data?.rows).toEqual([
      ['<span class="cm-inline-code">c</span>', '<a href="u" class="cm-link">t</a>'],
    ]);
  });

  it("captures each cell's source range for the cell editor", () => {
    const doc = "| A | B |\n| --- | --- |\n| 1 | 22 |";
    const [c1, c2] = parseAllTables(doc)[0].data.rows[0];
    expect(doc.slice(c1.from, c1.to).trim()).toBe("1");
    expect(doc.slice(c2.from, c2.to).trim()).toBe("22");
    expect(c1.to).toBeLessThanOrEqual(c2.from);
  });

  it("reconstructs empty cells so blank/inserted rows and columns keep their shape", () => {
    // Lezer emits no TableCell for an empty cell; without reconstruction the
    // blank middle cell and the all-blank inserted row would simply vanish.
    const data = parseFirstTable(
      "| A | B | C |\n| --- | --- | --- |\n| 1 |  | 3 |\n|  |  |  |",
    );
    expect(data?.header).toEqual(["A", "B", "C"]);
    expect(data?.rows).toEqual([
      ["1", "", "3"],
      ["", "", ""],
    ]);
  });

  it("reads a later delimiter-like line as a body row, as GFM does", () => {
    const models = parseAllTables(
      "| A | B |\n| --- | --- |\n| 1 | 2 |\n| C | D |\n| --- | --- |\n| 3 | 4 |",
    );
    expect(models).toHaveLength(1);
    expect(content(models[0].data)).toEqual({
      header: ["A", "B"],
      rows: [
        ["1", "2"],
        ["C", "D"],
        ["---", "---"],
        ["3", "4"],
      ],
      alignments: [null, null],
    });
  });

  it("keeps a body row of single dashes as a row", () => {
    const models = parseAllTables("| a | b |\n|---|---|\n| 1 | 2 |\n| - | - |\n| 3 | 4 |");
    expect(models).toHaveLength(1);
    expect(content(models[0].data).rows).toEqual([
      ["1", "2"],
      ["-", "-"],
      ["3", "4"],
    ]);
  });
});
