/**
 * A table redrawn because a label it refers to gained or lost its
 * definition is read again from a tree. While the parse falls short of the
 * table, that waits for a tree that reaches it.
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
const doc = (paragraphs: number) =>
  "Intro\n\n| Ref |\n| --- |\n| [four] |\n\n" + Array.from({ length: paragraphs }, (_, i) => `Paragraph ${i}.\n`).join("\n") + "\n[four]: /x\n";

describe("a table whose label loses its definition while the parse is cut short", () => {
  it.each([3, 50, 2_000])("is drawn again once the parse reaches it (%i paragraphs between)", (paragraphs) => {
    const text = doc(paragraphs);
    const state = parsedState(text, extensions);
    const from = text.indexOf("[four]:");
    for (const changes of [[{ from, to: text.length }], [{ from: 0, insert: "x" }, { from, to: text.length }]]) {
      let next = withParseBudget("one chunk per transaction", () => state.update({ changes }).state);
      next = parsed(next);
      expect(spans(next.field(tableField))).toEqual(spans(allTables(next)));
    }
  });
});
