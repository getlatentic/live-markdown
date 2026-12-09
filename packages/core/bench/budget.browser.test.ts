/**
 * The work budget. Each corpus shape is opened at three sizes and the same
 * operations run in the same surroundings; the deterministic counters of
 * `counters.ts` (tree steps, document lines looked up, characters read,
 * collection and range-set steps, DOM nodes added, widgets built) are
 * compared:
 *
 * - at 1 MB and 2 MB a counter may exceed its 100 KB value by at most 10%,
 *   or 4 for small counts. The 4 is CodeMirror's height map, a balanced tree
 *   whose lookups read a line per level, so a caret move reads 3 more lines
 *   at 1 MB than at 100 KB, and no more at 2 MB. Characters may grow by 4
 *   lines of the note's mean length: which lines those lookups land on, at
 *   the viewport's edges, depends on how the machine's fonts wrap the text
 *   above, and a blank line on one machine is a paragraph on another. Tree
 *   steps may grow by a
 *   third: the syntax tree is balanced too, and a lookup that descends it
 *   takes a step per level, a level more as the note grows tenfold. Work
 *   that grows with the note grows tenfold at 1 MB;
 * - at 100 KB a counter the budget sets to zero must stay zero, and any
 *   other may use at most twice its count in `budget.ts`.
 *
 * Typing is measured twice: with a parse that keeps up, and with one cut
 * short after a chunk, as on a busy machine, where the parse that catches up
 * is part of the key.
 *
 * What is counted is not all the work. The parser's own work is left out,
 * and so is range-set work done a chunk of 250 ranges at a time
 * (CodeMirror's diff of the decorations it draws, and the chunks `map` and
 * `update` step through), regular expressions, layout and work a timer runs
 * later; `pnpm bench` reports milliseconds for those. The fence scenario is
 * left out: opening a fence changes every line below it, so its cost grows
 * with the document by nature.
 */

import { afterAll, describe, expect, it, vi } from "vitest";

import { budget, type BudgetedScenario } from "./budget";
import { corpus, type CorpusDoc } from "./corpus";
import { setParseBudget } from "../src/codemirror/core/parseBudget";
import { countReads } from "../src/codemirror/core/workCounters";
import { type WorkCount } from "./counters";
import { caretMoves, enter, openEditor, paste, treeCovers, typing, typingCutShort, type Plan, type Scenario } from "./scenarios";

const sizes = [100_000, 1_000_000, 2_000_000] as const;

/** Each operation starts from a tree that covers the document, so what it
 *  reads does not depend on how far a background parse had got. */
const settled = (operations: number, warmUp: number): Plan => ({ operations, warmUp, between: (view) => treeCovers(view) });

const scenarios: Record<BudgetedScenario, { scenario: Scenario; plan: Plan }> = {
  type: { scenario: typing, plan: settled(20, 5) },
  typeCut: { scenario: typingCutShort, plan: settled(20, 5) },
  caret: { scenario: caretMoves, plan: settled(30, 5) },
  enter: { scenario: enter, plan: settled(10, 2) },
  paste: { scenario: paste, plan: settled(2, 1) },
};

// A parse round that runs to its target, so how far the tree reaches after
// an edit does not depend on the machine's speed.
const stopCounting = countReads();
const restoreBudget = setParseBudget("never runs out");
afterAll(() => {
  restoreBudget();
  stopCounting();
});

type Counts = Record<BudgetedScenario, WorkCount>;

/** CodeMirror warns when a layout pass does not settle: the viewport swung
 *  back and forth instead, rebuilding what it showed each time. */
const UNSETTLED = /Measure loop restarted|Viewport failed to stabilize/;

async function countsFor(doc: CorpusDoc): Promise<Counts> {
  const counts = {} as Counts;
  const editor = await openEditor(doc.text, "full");
  const warn = vi.spyOn(console, "warn");
  try {
    // One editor for all four: each leaves the spot it works at as it found
    // it, apart from the typed characters and the lines Enter adds below.
    for (const name of Object.keys(scenarios) as BudgetedScenario[]) {
      const { scenario, plan } = scenarios[name];
      counts[name] = (await scenario.run(editor.view, doc, plan)).work;
    }
    const unsettled = warn.mock.calls.map(([message]) => String(message)).filter((message) => UNSETTLED.test(message));
    expect(unsettled, `${doc.text.length} bytes`).toEqual([]);
  } finally {
    warn.mockRestore();
    editor.destroy();
  }
  return counts;
}

const HEIGHT_MAP_LINES = 4;

/** Whether `count`, at 1 MB or 2 MB, is no more than its 100 KB `base`
 *  allows, in a note whose lines are `lineLength` long on average: see the
 *  head of this file. */
function grewWithin(counter: keyof WorkCount, count: number, base: number, lineLength: number): boolean {
  if (counter === "treeSteps") return count <= Math.ceil((base * 4) / 3);
  const lines = counter === "charsRead" ? HEIGHT_MAP_LINES * lineLength : HEIGHT_MAP_LINES;
  return count <= base + Math.max(lines, base * 0.1);
}

const meanLineLength = (text: string): number => text.length / text.split("\n").length;
const withinBudget = (count: number, budgeted: number): boolean => (budgeted === 0 ? count === 0 : count <= budgeted * 2);

/** Timed by `pnpm bench`, not budgeted: `@lezer/markdown` 1.7.2 reads a
 *  paragraph's links in time that grows with the square of their number, so
 *  one run of this shape takes over ten minutes. */
const UNBUDGETED = new Set(["paragraph-links"]);

describe("the counted work per operation does not grow with the document", () => {
  for (const shape of corpus.filter(({ name }) => !UNBUDGETED.has(name))) {
    it(shape.name, { timeout: 300_000 }, async () => {
      // Unmeasured: the first document of a shape loads what it needs (KaTeX,
      // mermaid, fenced languages), and a load that lands mid-run changes
      // what is drawn.
      await countsFor(shape.build(20_000));
      const bySize: Counts[] = [];
      const lineLengths: number[] = [];
      for (const bytes of sizes) {
        const doc = shape.build(bytes);
        lineLengths.push(meanLineLength(doc.text));
        bySize.push(await countsFor(doc));
      }
      console.log(`BENCH_COUNTS ${shape.name} ${JSON.stringify(bySize)}`);
      const [base] = bySize;
      for (const name of Object.keys(scenarios) as BudgetedScenario[]) {
        for (const counter of Object.keys(base[name]) as (keyof WorkCount)[]) {
          const budgeted = budget[shape.name][name][counter];
          expect(withinBudget(base[name][counter], budgeted), `${shape.name} ${name} ${counter} at 100 KB: ${base[name][counter]}, budget ${budgeted}`).toBe(true);
          for (const [i, counts] of bySize.entries()) {
            const label = `${shape.name} ${name} ${counter} at ${sizes[i] / 1000} KB: ${counts[name][counter]}, at 100 KB: ${base[name][counter]}`;
            expect(grewWithin(counter, counts[name][counter], base[name][counter], lineLengths[i]), label).toBe(true);
          }
        }
      }
    });
  }
});
