/** The edits that `model/InlineEdit.lean` proves right for text of any length:
 *  `inline-edit.tsv` and `inline-styles.tsv` are what its definitions answer. */

import { expect, it } from "vitest";

import answers from "../../../model/inline-edit.tsv?raw";
import styleAnswers from "../../../model/inline-styles.tsv?raw";
import { type Cover, nested, replaced, type Style } from "./model";
import { withoutStyle, withStyle } from "./style";

const LINK = { name: "Link", open: "[", close: "](u)" };
const rows = answers.trim().split("\n");

it("edits a cover as the proved definition does", () => {
  const wrong = rows.filter((row) => {
    const [a, b, n, start, stop] = row.split("\t").map(Number);
    const { covers } = replaced({ text: "wxyz", covers: [{ style: LINK, from: start, to: stop }], atoms: [] }, a, b, "Q".repeat(n));
    return row !== [a, b, n, start, stop, covers[0]?.from ?? "gone", covers[0]?.to ?? "gone"].join("\t");
  });
  expect(rows.length).toBeGreaterThan(400);
  expect(wrong).toEqual([]);
});

const BOLD = { name: "StrongEmphasis", open: "**", close: "**" };
const ITALIC = { name: "Emphasis", open: "*", close: "*" };

const covering = (ranges: string, style: Style): Cover[] =>
  ranges.split(" ").map((range) => {
    const [from, to] = range.split("-").map(Number);
    return { style, from, to };
  });

const shown = (covers: readonly Cover[]): string => covers.map(({ from, to }) => `${from}-${to}`).join(" ");

const STYLED: Record<string, (first: string, second: string) => readonly Cover[]> = {
  on: (range, covers) => withStyle({ text: "vwxyz", covers: covering(covers, BOLD), atoms: [] }, covering(range, BOLD)[0].from, covering(range, BOLD)[0].to, BOLD).covers,
  off: (range, covers) => withoutStyle({ text: "vwxyz", covers: covering(covers, BOLD), atoms: [] }, covering(range, BOLD)[0].from, covering(range, BOLD)[0].to, BOLD.name).covers,
  cross: (outer, inner) => nested([...covering(outer, BOLD), ...covering(inner, ITALIC)]).filter(({ style }) => style === ITALIC),
};

it("puts a style on, takes it off and splits one that crosses another as the proved definitions do", () => {
  const styleRows = styleAnswers.trimEnd().split("\n");
  const wrong = styleRows.filter((row) => {
    const [edit, first, second, answer] = row.split("\t");
    return shown(STYLED[edit](first, second)) !== answer;
  });
  expect(styleRows.length).toBeGreaterThan(400);
  expect(wrong).toEqual([]);
});
