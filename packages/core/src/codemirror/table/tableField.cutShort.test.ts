/**
 * A table redrawn because a label it refers to gained or lost its
 * definition is read again from a tree. Deleting a definition whole takes
 * its label away at once, before the cut-short parse reaches the table, so
 * the redraw waits for a tree that reaches it.
 */
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { type DecorationSet } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { linkDefinitions } from "../core/linkResolution";
import { withParseBudget } from "../core/parseBudget";
import { parsed, parsedState } from "../core/randomEdits";
import { TableWidgetV2 } from "../tablev2/tableWidgetV2";
import { allTables, tableField } from "./tableField";

const spans = (set: DecorationSet): string[] => {
  const rows: string[] = [];
  for (const cursor = set.iter(); cursor.value; cursor.next()) {
    rows.push(`${cursor.from}-${cursor.to} ${JSON.stringify((cursor.value.spec.widget as TableWidgetV2).data.rows)}`);
  }
  return rows;
};

const extensions = [markdown({ base: markdownLanguage }), linkDefinitions, tableField];
const between = (paragraphs: number) => Array.from({ length: paragraphs }, (_, i) => `Paragraph ${i}.\n`).join("\n");
const table = "| Ref |\n| --- |\n| [four] |\n";
const definition = "[four]: /x\n";

const definitionFirst = (paragraphs: number) => `Intro\n\n${definition}\n${between(paragraphs)}\n${table}`;
const tableFirst = (paragraphs: number) => `Intro\n\n${table}\n${between(paragraphs)}\n${definition}`;

describe("a table whose label loses its definition while the parse is cut short", () => {
  it.each([
    ["definition first", 3, definitionFirst],
    ["definition first", 50, definitionFirst],
    ["definition first", 2_000, definitionFirst],
    ["table first", 3, tableFirst],
  ] as const)("is drawn again once the parse reaches it (%s, %i paragraphs between)", (_layout, paragraphs, doc) => {
    const text = doc(paragraphs);
    const state = parsedState(text, extensions);
    const from = text.indexOf(definition);
    const to = from + definition.length;
    for (const changes of [[{ from, to }], [{ from: 0, insert: "x" }, { from, to }]]) {
      let next = withParseBudget("one chunk per transaction", () => state.update({ changes }).state);
      next = parsed(next);
      expect(spans(next.field(tableField))).toEqual(spans(allTables(next)));
    }
  });
});
