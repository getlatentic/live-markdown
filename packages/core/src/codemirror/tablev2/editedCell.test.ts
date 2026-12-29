// @vitest-environment jsdom
/** A cell being typed in, while its table is changed in every way at once. */

import type { ChangeSpec, EditorState } from "@codemirror/state";
import fc from "fast-check";
import { expect, it } from "vitest";

import { destroyEditors, makeEditor } from "../core/editorTestHarness";
import { textChange, textChanges } from "../core/textDiff";
import { cellAt } from "../table/tableCellNav";
import { modelAt } from "../table/tableGeometry";
import { EditedCell } from "./editedCell";

/** A row and a column keep their name whatever happens to their text. */
interface Grid {
  cols: { name: number; title: string }[];
  rows: { name: number; cells: Record<number, string> }[];
}

type Step = { kind: "row" | "col"; what: "add" | "remove" | "swap"; a: number; b: number } | { kind: "text"; a: number; b: number; text: string };

const word = fc.constantFrom("no", "yes", "two", "three", "", "Ọ́lá", "a b");
const step: fc.Arbitrary<Step> = fc.oneof(
  fc.record({ kind: fc.constantFrom("row" as const, "col" as const), what: fc.constantFrom("add" as const, "remove" as const, "swap" as const), a: fc.nat(5), b: fc.nat(5) }),
  fc.record({ kind: fc.constant("text" as const), a: fc.nat(5), b: fc.nat(5), text: word }),
);

function changed(grid: Grid, steps: Step[], fresh: string[]): Grid {
  let { cols, rows } = grid;
  steps.forEach((step, index) => {
    const name = 100 + index;
    const text = fresh[index % fresh.length];
    if (step.kind === "text") {
      const [row, col] = [step.a % (rows.length + 1), step.b % cols.length];
      if (row === 0) cols = cols.map((old, at) => (at === col ? { ...old, title: step.text } : old));
      else rows = rows.map((old, at) => (at === row - 1 ? { ...old, cells: { ...old.cells, [cols[col].name]: step.text } } : old));
      return;
    }
    const inPlace = <T>(items: T[], added: T): T[] => {
      const [a, b] = [step.a % items.length, step.b % items.length];
      if (step.what === "add") return [...items.slice(0, a), added, ...items.slice(a)];
      if (step.what === "remove") return items.length > 1 ? items.filter((_, at) => at !== a) : items;
      return items.map((item, at) => (at === a ? items[b] : at === b ? items[a] : item));
    };
    if (step.kind === "row") rows = inPlace(rows, { name, cells: Object.fromEntries(cols.map((col) => [col.name, text])) });
    else {
      cols = inPlace(cols, { name, title: text });
      rows = rows.map((row) => ({ ...row, cells: { [name]: text, ...row.cells } }));
    }
  });
  return { cols, rows };
}

const textsOf = ({ cols, rows }: Grid): string[][] => [cols.map((col) => col.title), ...rows.map((row) => cols.map((col) => row.cells[col.name]))];

function written(grid: Grid, isPadded: boolean): string {
  const texts = textsOf(grid);
  const width = (col: number): number => (isPadded ? Math.max(3, ...texts.map((row) => row[col].length)) : 0);
  const line = (row: string[]): string => `| ${row.map((text, col) => text.padEnd(width(col))).join(" | ")} |`;
  return [line(texts[0]), line(grid.cols.map((_, col) => "-".repeat(Math.max(3, width(col))))), ...texts.slice(1).map(line)].join("\n");
}

const grid: fc.Arbitrary<Grid> = fc.record({ cols: fc.integer({ min: 1, max: 3 }), rows: fc.integer({ min: 1, max: 4 }) }).chain(({ cols, rows }) =>
  fc.array(word, { minLength: cols * (rows + 1), maxLength: cols * (rows + 1) }).map((texts) => ({
    cols: Array.from({ length: cols }, (_, col) => ({ name: col, title: texts[col] })),
    rows: Array.from({ length: rows }, (_, row) => ({ name: row, cells: Object.fromEntries(Array.from({ length: cols }, (_, col) => [col, texts[(row + 1) * cols + col]])) })),
  })),
);

const shapes = ["smallest", "words", "lines", "whole"] as const;
type Shape = (typeof shapes)[number];

function changeOf(before: string, after: string, shape: Shape): ChangeSpec | null {
  const change = textChange(before, after);
  if (!change || shape === "smallest") return change;
  if (shape === "lines") return textChanges(before, after);
  if (shape === "whole") return { from: 0, to: before.length, insert: after };
  const from = before.slice(0, change.from).lastIndexOf(" ") + 1;
  const space = before.indexOf(" ", change.to);
  const to = space < 0 ? before.length : space;
  return { from, to, insert: after.slice(from, after.length - (before.length - to)) };
}

const cellText = (state: EditorState, cell: EditedCell): string => {
  const model = modelAt(state, cell.tableFrom)!;
  const { from, to } = cellAt(model, cell.ref.row, cell.ref.col)!;
  return state.sliceDoc(from, to);
};

it("puts what is typed in its own cell, or in none", () => {
  const RUNS = Number(import.meta.env.EDITED_CELL_RUNS ?? 1500);
  const followed = { yes: 0, no: 0 };
  fc.assert(
    fc.property(
      fc.record({
        grid,
        row: fc.nat(4),
        col: fc.nat(2),
        steps: fc.array(step, { minLength: 1, maxLength: 4 }),
        fresh: fc.array(word, { minLength: 1, maxLength: 3 }),
        shape: fc.constantFrom(...shapes),
        isPadded: fc.boolean(),
        after: fc.constantFrom("", "\n\nEnd", "\n\n| no | yes |\n| - | - |\n| two | three |"),
      }),
      ({ grid, steps, fresh, shape, isPadded, after, ...at }) => {
        const [row, col] = [at.row % (grid.rows.length + 1), at.col % grid.cols.length];
        const before = written(grid, false) + after;
        const now = changed(grid, steps, fresh);
        const view = makeEditor(before, 0);
        const cell = EditedCell.at(view.state, 0, { row, col }, 0)!;
        cell.text = `${cell.text}X`;
        const change = changeOf(before, written(now, isPadded) + after, shape);
        if (!change) return;
        const edit = view.state.update({ changes: change });
        const isFollowed = cell.follow(edit);
        destroyEditors();
        followed[isFollowed ? "yes" : "no"]++;
        if (!isFollowed) return;

        const typed = cell.write(edit.state);
        const end = typed ? edit.state.update({ changes: typed }).state : edit.state;
        expect(cell.tableFrom).toBe(0);
        expect(cellText(end, cell)).toContain("X");

        const [oldTexts, nowTexts] = [textsOf(grid), textsOf(now)];
        const to = cell.ref;
        const same = (a: string[], b: string[]): boolean => JSON.stringify(a) === JSON.stringify(b);
        const without = (texts: string[], at: number): string[] => texts.filter((_, index) => index !== at);
        // A table is text: what reads the same as the cell moved is the cell. A
        // column is its title, or its place when only the title changed. A row
        // is all its texts, or its place when all the other rows stayed.
        const isRetitled = to.col === col && same(without(oldTexts[0], col), without(nowTexts[0], col));
        const isSameColumn = now.cols[to.col].name === grid.cols[col].name || nowTexts[0][to.col] === oldTexts[0][col] || isRetitled;
        const isNamedOnce = (title: string): boolean => [oldTexts, nowTexts].every((texts) => texts[0].filter((other) => other === title).length === 1);
        const isSameHeader = same(oldTexts[0], nowTexts[0]);
        const kept = oldTexts[0].flatMap((title, at) => (isSameHeader ? [{ at, now: at }] : isNamedOnce(title) ? [{ at, now: nowTexts[0].indexOf(title) }] : []));
        const [rowsWere, rowsAre] = [oldTexts.map((cells) => JSON.stringify(kept.map((c) => cells[c.at]))), nowTexts.map((cells) => JSON.stringify(kept.map((c) => cells[c.now])))];
        const [aboveWas, belowWas] = [rowsWere.slice(1, row), rowsWere.slice(row + 1)];
        const isPutInBetween =
          same(aboveWas, rowsAre.slice(1, row)) && same(belowWas, rowsAre.slice(rowsAre.length - belowWas.length)) && to.row >= row && to.row < rowsAre.length - belowWas.length;
        const isOnce = (texts: string[], text: string): boolean => text !== "" && texts.filter((other) => other === text).length === 1;
        const own = oldTexts[row][col];
        const [colWas, colIs] = [oldTexts.map((cells) => cells[col]).slice(1), nowTexts.map((cells) => cells[to.col]).slice(1)];
        const isColumnKept = same(colWas, colIs) && isOnce(colWas, own) && to.row === row;
        const isNamedTheSame = row === 0 ? to.row === 0 : now.rows[to.row - 1]?.name === grid.rows[row - 1].name;
        const isSameRow = isNamedTheSame || rowsAre[to.row] === rowsWere[row] || (row > 0 && (isPutInBetween || isColumnKept));
        // Whatever else is alike, a text that is once in the table shows where its cell went.
        const isLost = isOnce(oldTexts.flat(), own) && isOnce(nowTexts.flat(), own) && nowTexts[to.row][to.col] !== own;
        if (isLost || !isSameColumn || !isSameRow) {
          throw new Error(`${row},${col} went to ${to.row},${to.col}\n${before}\n->\n${end.doc}`);
        }
      },
    ),
    { numRuns: RUNS, ...(import.meta.env.EDITED_CELL_SEED ? { seed: Number(import.meta.env.EDITED_CELL_SEED) } : {}) },
  );
  // Giving up each time would pass too.
  expect(followed.yes).toBeGreaterThan(RUNS / 5);
});

it.each([
  ["a column comes in beside a row still empty", "| Name | Status |\n| - | - |\n| ann | todo |\n|  |  |", [2, 0], [2, 0], "| Name | Status | New |\n| - | - | - |\n| ann | todo |  |\n|  |  |  |"],
  ["the column beside an empty cell goes", "| Name | Status |\n| - | - |\n| ann | todo |\n| bob |  |", [2, 1], [2, 0], "| Status |\n| - |\n| todo |\n|  |"],
  ["its column gets a new title and the table is spaced anew", "| Name | Status |\n| ---- | ------ |\n| ann  | todo   |", [1, 0], [1, 0], "| Who | Status |\n| --- | ------ |\n| ann | todo   |"],
] as const)("goes on when %s", (_, before, [row, col], [rowNow, colNow], after) => {
  const view = makeEditor(before, 0);
  const cell = EditedCell.at(view.state, 0, { row, col }, 0)!;
  expect(cell.follow(view.state.update({ changes: textChange(before, after)! }))).toBe(true);
  destroyEditors();
  expect(cell.ref).toEqual({ row: rowNow, col: colNow });
});

it("goes on in a column with no title when another comes in after it", () => {
  const before = "|  | Mon |\n| - | - |\n| am | x |\n| pm | y |";
  const after = "|  | Mon | Tue |\n| - | - | - |\n| am | x |  |\n| pm | y |  |";
  const view = makeEditor(before, 0);
  const cell = EditedCell.at(view.state, 0, { row: 1, col: 0 }, 2)!;
  expect(cell.follow(view.state.update({ changes: textChange(before, after)! }))).toBe(true);
  destroyEditors();
  expect(cell.ref).toEqual({ row: 1, col: 0 });
});

it("gives up when its row went and another took its text, one column having no title", () => {
  const before = "| no |  |\n| --- | --- |\n| no | no |\n| no | no |\n| two | yes |";
  const after = "|  | no |\n| --- | --- |\n| no | two |\n| no | no |";
  const view = makeEditor(before, 0);
  const cell = EditedCell.at(view.state, 0, { row: 3, col: 0 }, 0)!;
  expect(cell.follow(view.state.update({ changes: textChange(before, after)! }))).toBe(false);
  destroyEditors();
});

it.each([
  ["it gets a title and another comes in after it", "| Name |  |\n| - | - |\n| Ada |  |", "| Name | Notes |  |\n| - | - | - |\n| Ada |  |  |"],
  ["it goes and another comes in before", "| Name |  |\n| - | - |\n| Ada | x |", "|  | Name |\n| - | - |\n|  | Ada |"],
])("gives up on a column with no title when %s", (_, before, after) => {
  const view = makeEditor(before, 0);
  const cell = EditedCell.at(view.state, 0, { row: 1, col: 1 }, 0)!;
  expect(cell.follow(view.state.update({ changes: textChange(before, after)! }))).toBe(false);
  destroyEditors();
});

it("goes with its row when the rows are sorted, others between them staying", () => {
  const before = "| Who | Done |\n| - | - |\n| Zed | no |\n| Kim | yes |\n| Lee | yes |\n| Ada | no |";
  const after = "| Who | Done |\n| - | - |\n| Ada | no |\n| Kim | yes |\n| Lee | yes |\n| Zed | no |";
  const view = makeEditor(before, 0);
  const cell = EditedCell.at(view.state, 0, { row: 1, col: 0 }, 3)!;
  cell.text = "Zedmy";
  expect(cell.follow(view.state.update({ changes: textChanges(before, after) }))).toBe(true);
  destroyEditors();
  expect([cell.ref, cell.text]).toEqual([{ row: 4, col: 0 }, "Zedmy"]);
});

/** Every text once, so each row and column is known. */
const plainGrid = fc.record({ cols: fc.integer({ min: 2, max: 3 }), rows: fc.integer({ min: 1, max: 4 }) }).map(({ cols, rows }): Grid => ({
  cols: Array.from({ length: cols }, (_, col) => ({ name: col, title: `T${col}` })),
  rows: Array.from({ length: rows }, (_, row) => ({ name: row, cells: Object.fromEntries(Array.from({ length: cols }, (_, col) => [col, `r${row}c${col}`])) })),
}));

it("goes on in its cell through each edit that leaves the row and column there", () => {
  fc.assert(
    fc.property(plainGrid, fc.nat(4), fc.nat(2), step, fc.constantFrom(...shapes), fc.boolean(), (grid, r, c, step, shape, isPadded) => {
      const [row, col] = [r % (grid.rows.length + 1), c % grid.cols.length];
      const now = changed(grid, [step], ["new"]);
      const rowNow = row === 0 ? 0 : now.rows.findIndex(({ name }) => name === grid.rows[row - 1].name) + 1;
      const colNow = now.cols.findIndex(({ name }) => name === grid.cols[col].name);
      if (colNow < 0 || (row > 0 && rowNow === 0)) return;
      const before = written(grid, false);
      const change = changeOf(before, written(now, isPadded), shape);
      if (!change) return;
      // A title written anew with the whole table may be another column's.
      if (step.kind === "text" && step.a % (grid.rows.length + 1) === 0 && step.b % grid.cols.length === col && (shape !== "smallest" || isPadded)) return;
      const view = makeEditor(before, 0);
      const cell = EditedCell.at(view.state, 0, { row, col }, 0)!;
      const isFollowed = cell.follow(view.state.update({ changes: change }));
      destroyEditors();
      expect(isFollowed && cell.ref).toEqual({ row: rowNow, col: colNow });
    }),
    { numRuns: 400 },
  );
});
