/** The parts of the line-key check cover the whole table, each key once. */
import { expect, it } from "vitest";

import { KEYS } from "./explore";
import { HOST } from "./hostExample";
import { HOST_PARTS, PARTS, type Recorded } from "./parts";
import { EDITOR, HOST_EXAMPLE } from "./recorded";

const keysIn = ({ table }: Recorded): string[] => {
  const [, ...rows] = table.trimEnd().split("\n");
  return [...new Set(rows.map((row) => row.slice(0, row.indexOf("\t"))))].sort();
};

it("has every key in one part, and no row of another", () => {
  expect(PARTS.flat().sort()).toEqual(KEYS.map(({ name }) => name).sort());
  expect(keysIn(EDITOR)).toEqual(PARTS.flat().sort());
});

it("has every key of the host example in one part, and no row of another", () => {
  expect(HOST_PARTS.flat().sort()).toEqual([...HOST.keys!].sort());
  expect(keysIn(HOST_EXAMPLE)).toEqual(HOST_PARTS.flat().sort());
  expect(HOST_EXAMPLE.table).toContain("definition");
});
