/**
 * How `--shard` divides the test files. Vitest gives each shard as many files
 * as the next, but some files take minutes and most take a second. Here the
 * slow ones are dealt out first, each to the shard with the least to do, and
 * a shard starts with its slowest.
 */
import { relative } from "node:path";

import { BaseSequencer, type TestSpecification } from "vitest/node";

/** Seconds a slow test file takes on a CI runner. A file with no entry counts
 *  as a second; an entry that is out of date only makes the shards uneven. */
export const SLOW: Readonly<Record<string, number>> = {
  "src/codemirror/lineKeys/hostExample.1.test.ts": 170,
  "src/codemirror/lineKeys/hostExample.2.test.ts": 100,
  "src/codemirror/lineKeys/hostExample.3.test.ts": 90,
  "src/codemirror/lineKeys/lineKeys.1.test.ts": 160,
  "src/codemirror/lineKeys/lineKeys.2.test.ts": 140,
  "src/codemirror/lineKeys/lineKeys.3.test.ts": 140,
  "src/codemirror/lineKeys/lineKeys.4.test.ts": 120,
  "src/codemirror/lineKeys/lineKeys.5.test.ts": 150,
  "src/codemirror/seen/editsKeepMarkers.test.ts": 105,
  "src/codemirror/actions/everyAction.1.test.ts": 70,
  "src/codemirror/actions/everyAction.2.test.ts": 70,
  "src/codemirror/actions/everyAction.3.test.ts": 70,
  "src/codemirror/actions/everyAction.4.test.ts": 70,
  "src/codemirror/actions/generatedNotes.1.test.ts": 70,
  "src/codemirror/actions/generatedNotes.2.test.ts": 70,
  "src/codemirror/actions/generatedNotes.3.test.ts": 70,
  "src/codemirror/actions/generatedNotes.4.test.ts": 70,
  "src/codemirror/structure/replaceAcross.test.ts": 60,
  "src/codemirror/structure/prefixModel.test.ts": 55,
  "src/codemirror/inline/excerptLaws.test.ts": 55,
  "src/codemirror/inline/noteStyleLaws.test.ts": 40,
  "src/codemirror/inline/breakLaws.test.ts": 40,
  "src/codemirror/structure/pasteOverBlocks.test.ts": 40,
  "src/codemirror/clipboard/cutAndPaste.test.ts": 40,
  "src/codemirror/actions/longList.test.ts": 40,
  "src/codemirror/structure/leafModel.test.ts": 35,
  "src/codemirror/format/caretAfterCommand.test.ts": 35,
  "src/codemirror/inline/noteEditLaws.test.ts": 30,
  "src/codemirror/math/mathPlugin.incremental.test.ts": 30,
  "src/codemirror/inline/laws.test.ts": 25,
  "src/codemirror/format/codeBlockIndent.test.ts": 20,
  "src/codemirror/inline/styleLaws.test.ts": 20,
  "src/codemirror/clipboard/lineJoinsText.test.ts": 15,
};

const seconds = (file: string): number => SLOW[file] ?? 1;

/** `files` with the slowest first; those as slow as each other by name, so
 *  that every machine has the same order. */
const slowestFirst = (files: readonly string[]): string[] => [...files].sort((a, b) => seconds(b) - seconds(a) || (a < b ? -1 : 1));

/** `files` in `count` shards that take about as long as each other. */
export function shards(files: readonly string[], count: number): string[][] {
  const dealt = Array.from({ length: count }, () => ({ files: [] as string[], total: 0 }));
  for (const file of slowestFirst(files)) {
    const least = dealt.reduce((a, b) => (b.total < a.total ? b : a));
    least.files.push(file);
    least.total += seconds(file);
  }
  return dealt.map((shard) => shard.files);
}

export class ByTime extends BaseSequencer {
  private nameOf(spec: TestSpecification): string {
    return relative(this.ctx.config.root, spec.moduleId).replaceAll("\\", "/");
  }

  override async shard(specs: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!;
    const own = new Set(shards(specs.map((spec) => this.nameOf(spec)), count)[index - 1]);
    return specs.filter((spec) => own.has(this.nameOf(spec)));
  }

  override async sort(specs: TestSpecification[]): Promise<TestSpecification[]> {
    return [...specs].sort((a, b) => seconds(this.nameOf(b)) - seconds(this.nameOf(a)));
  }
}
