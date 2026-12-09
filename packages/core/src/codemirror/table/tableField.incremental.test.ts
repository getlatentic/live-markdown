/**
 * The tables kept up to date edit by edit are the tables a fresh read of the
 * document gives, after any run of edits.
 */
import { syntaxTree } from "@codemirror/language";
import { Compartment, EditorState } from "@codemirror/state";
import type { DecorationSet } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { inlineScanRulesFacet } from "../core/inlineScan";
import { linkDefinitions } from "../core/linkResolution";
import { highlightScanRule } from "../highlight/highlightScanRule";
import { measureReads, readsAsMuch } from "../core/workCounters";
import { fuzzCases, LINKED, parsed, parsedState, randomDefinitionEdit, randomEdit, SAMPLE, SAMPLES, seeded } from "../core/randomEdits";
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

/** Cuts a long stretch of lines, or pastes a copy of one elsewhere: many
 *  tables go or come at once. */
function cutOrCopy(state: EditorState, random: () => number): { changes: { from: number; to?: number; insert?: string } } {
  const first = state.doc.line(1 + Math.floor(random() * state.doc.lines));
  const last = state.doc.line(Math.min(state.doc.lines, first.number + Math.floor(random() * 600)));
  if (random() < 0.5) return { changes: { from: first.from, to: last.to } };
  const at = state.doc.line(1 + Math.floor(random() * state.doc.lines)).from;
  return { changes: { from: at, insert: state.sliceDoc(first.from, last.to) + "\n" } };
}

describe("tables kept up to date by the blocks around each edit", () => {
  it.each(fuzzCases(16))("match a fresh read after every one of 400 random edits (%s, seed %i)", (sample, seed) => {
    const random = seeded(seed);
    let state = parsedState(SAMPLES[sample], [tableField]);
    for (let step = 0; step < 400; step++) {
      const spec = randomEdit(state, random);
      state = parsed(state.update(spec).state);
      // The parse may finish after the edit: that is one more transaction.
      state = state.update({}).state;
      expect(listed(state.field(tableField)), `${sample}, seed ${seed}, step ${step}: ${JSON.stringify(spec.changes)}\n${state.doc.toString()}`).toEqual(listed(allTables(state)));
    }
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])("match a fresh read while definitions come and go (seed %i)", (seed) => {
    const random = seeded(seed);
    let state = parsedState(LINKED, [linkDefinitions, tableField]);
    for (let step = 0; step < 400; step++) {
      const spec = randomDefinitionEdit(state, random);
      state = parsed(state.update(spec).state);
      state = state.update({}).state;
      expect(listed(state.field(tableField)), `seed ${seed}, step ${step}: ${JSON.stringify(spec.changes)}\n${state.doc.toString()}`).toEqual(listed(allTables(state)));
    }
  });

  /** Enough tables for several runs of 64, so edits split runs, empty them
   *  and move their starts while labels gain and lose definitions. */
  it.each([1, 2, 3, 4, 5, 6, 7, 8])("match a fresh read while definitions come and go among many tables (seed %i)", (seed) => {
    const random = seeded(seed);
    let state = parsedState(Array.from({ length: 80 }, () => LINKED).join("\n"), [linkDefinitions, tableField]);
    for (let step = 0; step < 150; step++) {
      const spec = random() < 0.1 ? cutOrCopy(state, random) : randomDefinitionEdit(state, random);
      state = parsed(state.update(spec).state);
      state = state.update({}).state;
      expect(listed(state.field(tableField)), `seed ${seed}, step ${step}: ${JSON.stringify(spec.changes)}`).toEqual(listed(allTables(state)));
    }
  });

  it("finds a table that refers to a label after an edit above it moved it past where its run began", () => {
    const plain = (i: number) => `| t${i} |\n| --- |\n| c |\n\n`;
    const tables = Array.from({ length: 200 }, (_, i) => (i === 64 || i === 130 ? "| L |\n| --- |\n| [lab] |\n\n" : plain(i))).join("");
    let state = parsedState(`Intro.\n\nOne.\n\nTwo.\n\nThree.\n\n${tables}[lab]: /u\n`, [linkDefinitions, tableField]);
    // A long word typed in the paragraph above moves every table, and changes none.
    state = parsed(state.update({ changes: { from: 2, insert: "word".repeat(2_000) } }).state);
    const at = state.doc.toString().lastIndexOf("[lab]:") + 1;
    state = parsed(state.update({ changes: { from: at, insert: "x" } }).state);
    expect(listed(state.field(tableField))).toEqual(listed(allTables(state)));
  });

  it("draws its cells again when an extension that renders text in them comes or goes", () => {
    const rules = new Compartment();
    const other = new Compartment();
    let state = parsedState("Intro.\n\n| a |\n| --- |\n| ==hi== |\n", [tableField, rules.of([]), other.of([])]);
    for (const config of [inlineScanRulesFacet.of(highlightScanRule), []]) {
      state = state.update({ effects: rules.reconfigure(config) }).state;
      expect(listed(state.field(tableField))).toEqual(listed(allTables(state)));
    }
    // Any other change of configuration keeps the tables as drawn.
    const drawn = state.field(tableField);
    expect(state.update({ effects: other.reconfigure(EditorState.tabSize.of(8)) }).state.field(tableField)).toBe(drawn);
  });

  /** Two hundred tables, runs of 64 from the first; `refers` are the ones
   *  whose cell refers to [lab]. Each is 18 characters and a blank line. */
  const runsDoc = (refers: number[]) => Array.from({ length: 200 }, (_, i) => (refers.includes(i) ? "| L |\n| --- |\n| [lab] |\n\n" : `| p |\n| --- |\n| c${String(i).padStart(4, "0")} |\n\n`)).join("") + "[lab]: /u\n";
  const tableAt = (index: number) => index * 25;
  /** `state` after a key in the label of [lab]'s definition, which takes the definition from [lab]. */
  const flipLab = (state: EditorState) => parsed(state.update({ changes: { from: state.doc.toString().lastIndexOf("[lab]:") + 1, insert: "x" } }).state);

  it("finds a table that refers to a label after one transaction moved it into another run", () => {
    let state = parsedState(runsDoc([10]), [linkDefinitions, tableField]);
    const moved = state.sliceDoc(tableAt(10), tableAt(11));
    state = parsed(state.update({ changes: [{ from: tableAt(10), to: tableAt(11) }, { from: tableAt(150), insert: moved }] }).state);
    state = flipLab(state);
    expect(listed(state.field(tableField))).toEqual(listed(allTables(state)));
  });

  it("finds a table that refers to a label after an edit replaced the start of its run", () => {
    let state = parsedState(runsDoc([63]), [linkDefinitions, tableField]);
    const swapped = "| p |\n| --- |\n| c0063 |\n\n| L |\n| --- |\n| [lab] |\n\n";
    state = parsed(state.update({ changes: { from: tableAt(63), to: tableAt(65), insert: swapped } }).state);
    state = flipLab(state);
    expect(listed(state.field(tableField))).toEqual(listed(allTables(state)));
  });

  it("reads again only the tables that refer to a label that came or went", () => {
    let doc = "| Ref |\n| --- |\n| [new] |\n\n";
    for (let i = 0; i < 300; i++) doc += `| a${i} | b |\n| --- | --- |\n| c | [link](/x) |\n\n`;
    const state = parsedState(doc, [linkDefinitions, tableField]);
    const tr = state.update({ changes: { from: doc.length, insert: "[new]: /new\n" } });
    const entered = countEntered(() => tr.state);
    expect(tr.state.field(linkDefinitions).labels.has("new")).toBe(true);
    expect(listed(tr.state.field(tableField))[0]).not.toEqual(listed(state.field(tableField))[0]);
    expect(listed(tr.state.field(tableField))).toEqual(listed(allTables(tr.state)));
    expect(entered).toBeLessThan(200);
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

/** Tree nodes entered by every tree walk while `run` runs. */
function countEntered(run: () => void): number {
  type Iterate = (this: unknown, spec: { enter: (node: unknown) => unknown; [key: string]: unknown }) => void;
  const proto = Object.getPrototypeOf(syntaxTree(EditorState.create({}))) as { iterate: Iterate };
  const iterate = proto.iterate;
  let entered = 0;
  proto.iterate = function (spec) {
    const enter = spec.enter;
    return iterate.call(this, { ...spec, enter: (node: unknown) => (entered++, enter(node)) });
  };
  try {
    run();
  } finally {
    proto.iterate = iterate;
  }
  return entered;
}

describe("tables kept in runs by the labels they refer to", () => {
  const plain = (i: number) => `| p |\n| --- |\n| c${String(i).padStart(5, "0")} |\n\n`;
  const expectReadsAsMuch = (large: ReturnType<typeof measureReads>, small: ReturnType<typeof measureReads>) =>
    expect(readsAsMuch(large, small), `${JSON.stringify(large)} against ${JSON.stringify(small)}`).toBe(true);

  const referring = "| L |\n| --- |\n| [lab] |\n\n";

  /** A key in a definition's label after `count` tables were pasted, fifty
   *  at a time, after `head`, which ends with the one table that refers to
   *  it. */
  const flipAfterPastes = (count: number, head: string) => {
    let state = parsedState(`${head}End.\n\n[lab]: /u\n`, [linkDefinitions, tableField]);
    for (let pasted = 0; pasted < count; pasted += 50) {
      state = parsed(state.update({ changes: { from: head.length, insert: Array.from({ length: 50 }, (_, i) => plain(pasted + i)).join("") } }).state);
    }
    const at = state.doc.toString().lastIndexOf("[lab]:") + 1;
    return measureReads(() => parsed(state.update({ changes: { from: at, insert: "x" } }).state).field(tableField));
  };

  // Below a plain table, the pastes land inside the run the referring table
  // begins, rather than at a run's start.
  it.each([
    ["the table that refers to it", referring],
    ["the table that refers to it, below a plain one", plain(99_999) + "Between.\n\n" + referring],
  ])("looks through as many tables for a label whatever the number pasted beside %s", (_where, head) => {
    expectReadsAsMuch(flipAfterPastes(2_000, head), flipAfterPastes(500, head));
  });

  /** A key in a definition's label after the whole note, the one table
   *  that refers to it and `count` others, was replaced by the same text,
   *  as when a note is loaded again or pasted over itself. */
  const flipAfterReplacingAll = (count: number) => {
    const text = "| L |\n| --- |\n| [lab] |\n\n" + Array.from({ length: count }, (_, i) => plain(i)).join("") + "[lab]: /u\n";
    let state = parsedState(text, [linkDefinitions, tableField]);
    state = parsed(state.update({ changes: { from: 0, to: state.doc.length, insert: text } }).state);
    const at = state.doc.toString().lastIndexOf("[lab]:") + 1;
    return measureReads(() => parsed(state.update({ changes: { from: at, insert: "x" } }).state).field(tableField));
  };

  it("looks through as many tables for a label whatever the number, after the whole note was replaced", () => {
    expectReadsAsMuch(flipAfterReplacingAll(2_000), flipAfterReplacingAll(200));
  });

  /** A hundred keys in a cell of the middle table of `count`: more than a
   *  run could take in before it is split, were each key counted as a table
   *  taken in. */
  const keysInCell = (count: number) => {
    const doc = Array.from({ length: count }, (_, i) => plain(i)).join("");
    let state = parsedState(doc, [linkDefinitions, tableField]);
    const at = doc.indexOf(`c${String(count >> 1).padStart(5, "0")}`) + 1;
    return measureReads(() => {
      for (let key = 0; key < 100; key++) {
        state = parsed(state.update({ changes: { from: at, insert: "x" } }).state);
        state.field(tableField);
      }
    });
  };

  it("reads as much for a key in a cell whatever the number of tables", () => {
    expectReadsAsMuch(keysInCell(300), keysInCell(30));
  });
});
