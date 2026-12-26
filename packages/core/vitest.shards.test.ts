import { existsSync } from "node:fs";
import { expect, it } from "vitest";

import { shards, SLOW } from "./vitest.shards";

const files = [...Object.keys(SLOW), ...Array.from({ length: 170 }, (_, i) => `src/quick${i}.test.ts`)];

it("puts every file in one shard, whatever order they come in", () => {
  const dealt = shards(files, 4);
  expect(dealt.flat().sort()).toEqual([...files].sort());
  expect(shards([...files].reverse(), 4)).toEqual(dealt);
});

it("gives the shards about as much to do", () => {
  const totals = shards(files, 4).map((shard) => shard.reduce((sum, file) => sum + (SLOW[file] ?? 1), 0));
  expect(Math.max(...totals) - Math.min(...totals)).toBeLessThan(10);
});

it("names files that are there", () => {
  expect(Object.keys(SLOW).filter((file) => !existsSync(file))).toEqual([]);
});
