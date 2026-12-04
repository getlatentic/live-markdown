/**
 * The tables kept up to date edit by edit are the tables a fresh read of the
 * document gives, after any run of edits.
 */
import { syntaxTree } from "@codemirror/language";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import type { DecorationSet } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { linkDefinitions } from "../core/linkResolution";
import { parsed, parsedState, randomEdit, SAMPLE, seeded } from "../core/randomEdits";
import type { TableWidgetV2 } from "../tablev2/tableWidgetV2";
import { allTables, tableField } from "./tableField";

function listed(set: DecorationSet): string[] {
  const rows: string[] = [];
  set.between(0, Number.MAX_SAFE_INTEGER, (from, to, decoration) => {
    const widget = decoration.spec.widget as TableWidgetV2;
    // What is drawn and where; the positions a widget read its cells at go
    // stale by design, and are not part of what it draws.
    const shown = (cell: { html: string; from: number; to: number }): [string, number] => [cell.html, cell.to - cell.from];
    const { header, rows: body, alignments } = widget.data;
    rows.push(`${from}-${to} ${JSON.stringify([alignments, header.map(shown), body.map((row) => row.map(shown))])}`);
  });
  return rows;
}

describe("tables kept up to date by the blocks around each edit", () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])("match a fresh read after every one of 400 random edits (seed %i)", (seed) => {
    const random = seeded(seed);
    let state = parsedState(SAMPLE, [tableField]);
    for (let step = 0; step < 400; step++) {
      const spec = randomEdit(state, random);
      state = parsed(state.update(spec).state);
      // The parse may finish after the edit: that is one more transaction.
      state = state.update({}).state;
      expect(listed(state.field(tableField)), `seed ${seed}, step ${step}: ${JSON.stringify(spec.changes)}\n${state.doc.toString()}`).toEqual(listed(allTables(state)));
    }
  });

  it("keeps the widget of a table the edit is not near", () => {
    const state = parsedState(SAMPLE, [tableField]);
    const first = listed(state.field(tableField))[0];
    const end = state.doc.length;
    const after = parsed(state.update({ changes: { from: end, insert: "x" } }).state);
    expect(listed(after.field(tableField))[0]).toBe(first);
    const widgets = (set: DecorationSet): unknown[] => {
      const found: unknown[] = [];
      set.between(0, 200, (_from, _to, decoration) => void found.push(decoration.spec.widget));
      return found;
    };
    expect(widgets(after.field(tableField))[0]).toBe(widgets(state.field(tableField))[0]);
  });

  it("reads again only the tables that use a label a key renames, whatever the number of tables", () => {
    const read = [300, 3_000].map((count) => {
      let doc = "[ref]: /r\n\nprose\n\n| a |\n|---|\n| [ref] |\n\n";
      for (let i = 0; i < count; i++) doc += `| a | b |\n|---|---|\n| [other] ${i} | **b** |\n\nprose\n\n`;
      const state = parsedState(doc, [linkDefinitions, tableField]);
      const tr = state.update({ changes: { from: 2, insert: "x" } });
      syntaxTree(tr.startState);
      const tables = countTablesRead(() => tr.state.field(tableField));
      const after = parsed(tr.state);
      expect(listed(after.field(tableField))).toEqual(listed(allTables(after)));
      return tables;
    });
    expect(read).toEqual([1, 1]);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])("match a fresh read while definitions their cells use come and go (seed %i)", (seed) => {
    const random = seeded(seed);
    let state = parsedState(LABELLED, [linkDefinitions, tableField]);
    for (let step = 0; step < 200; step++) {
      const spec = labelEdit(state, random);
      state = parsed(state.update(spec).state);
      state = state.update({}).state;
      expect(listed(state.field(tableField)), `seed ${seed}, step ${step}: ${JSON.stringify(spec.changes)}\n${state.doc.toString()}`).toEqual(listed(allTables(state)));
    }
  });

  it("draws a cell's [label] again when its definition comes or goes far from the table", () => {
    const doc = "| a |\n|---|\n| [far] |\n\npara\n";
    let state = parsedState(doc, [linkDefinitions, tableField]);
    const html = (): string => listed(state.field(tableField))[0];
    const plain = html();

    state = parsed(state.update({ changes: { from: state.doc.length, insert: "\n[far]: /far\n" } }).state);
    expect(html()).toEqual(listed(allTables(state))[0]);
    expect(html()).not.toEqual(plain);

    state = parsed(state.update({ changes: { from: state.doc.toString().indexOf("[far]:"), to: state.doc.length } }).state);
    expect(html()).toEqual(plain);
  });
});

const LABELLED = `${SAMPLE}
| x | y |
|---|---|
| [aa] | [bb] |
| [cc] | plain |

[aa]: /a

| z |
|---|
| [bb] and [aa] |
`;

/** Pieces that make, break or rename a definition the cells use. */
const LABEL_PIECES = ["[aa]: /a\n", "[bb]: /b\n", "\n\n[cc]: /c\n", "[", "]", ": ", "a", "b", "```\n"];

function labelEdit(state: EditorState, random: () => number): TransactionSpec {
  if (random() < 0.5) return randomEdit(state, random);
  const from = Math.floor(random() * (state.doc.length + 1));
  return { changes: { from, insert: LABEL_PIECES[Math.floor(random() * LABEL_PIECES.length)] } };
}

/** Table nodes entered by every tree walk while `run` runs. */
function countTablesRead(run: () => void): number {
  type Iterate = (this: unknown, spec: { enter: (node: { name: string }) => unknown; [key: string]: unknown }) => void;
  const proto = Object.getPrototypeOf(syntaxTree(EditorState.create({}))) as { iterate: Iterate };
  const iterate = proto.iterate;
  let tables = 0;
  proto.iterate = function (spec) {
    const enter = spec.enter;
    return iterate.call(this, { ...spec, enter: (node: { name: string }) => (node.name === "Table" && tables++, enter(node)) });
  };
  try {
    run();
  } finally {
    proto.iterate = iterate;
  }
  return tables;
}
