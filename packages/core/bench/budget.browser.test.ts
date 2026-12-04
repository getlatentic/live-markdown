/**
 * The work budget. Each corpus shape is opened at three sizes and the same
 * operations run in the same surroundings; the deterministic counters of
 * `counters.ts` (tree nodes visited, tree walks, document lines read, DOM
 * nodes added, widgets built) are compared:
 *
 * - at 1 MB and 2 MB a counter may exceed its 100 KB value by at most 10%,
 *   or 4 for small counts: work per operation does not grow with the
 *   document. The 4 is CodeMirror's height map, a balanced tree whose
 *   lookups read a line per level, so a caret move reads 3 more lines at
 *   1 MB than at 100 KB, and no more at 2 MB;
 * - at 100 KB it may use at most twice the count in `budget.ts`, plus 2.
 *
 * Milliseconds are not budgeted; `pnpm bench` reports them. The fence
 * scenario is left out: opening a fence changes every line below it, so its
 * cost grows with the document by nature.
 *
 * The parser's own work is not counted. An edit inside one long paragraph
 * parses the whole paragraph again in `@lezer/markdown`: in bare CodeMirror
 * a key takes about 19 ms in a 100 KB paragraph and 300 ms in a 1 MB one.
 */

import { afterAll, describe, expect, it, vi } from "vitest";

import { budget, type BudgetedScenario } from "./budget";
import { corpus, type CorpusDoc } from "./corpus";
import { countWork, parseWithoutDeadline, type WorkCount } from "./counters";
import { caretMoves, enter, openEditor, paste, treeCovers, typing, type Plan, type Scenario } from "./scenarios";

const sizes = [100_000, 1_000_000, 2_000_000] as const;

/** Each operation starts from a tree that covers the document, so what it
 *  reads does not depend on how far a background parse had got. */
const settled = (operations: number, warmUp: number): Plan => ({ operations, warmUp, between: (view) => treeCovers(view) });

const scenarios: Record<BudgetedScenario, { scenario: Scenario; plan: Plan }> = {
  type: { scenario: typing, plan: settled(20, 5) },
  caret: { scenario: caretMoves, plan: settled(30, 5) },
  enter: { scenario: enter, plan: settled(10, 2) },
  paste: { scenario: paste, plan: settled(2, 1) },
};

const stopCounting = countWork();
const restoreDeadline = parseWithoutDeadline();
afterAll(() => {
  stopCounting();
  restoreDeadline();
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

const grewAtMost10Percent = (count: number, base: number): boolean => count <= base + Math.max(4, base * 0.1);
const withinBudget = (count: number, budgeted: number): boolean => count <= budgeted * 2 + 2;

describe("work per operation does not grow with the document", () => {
  for (const shape of corpus) {
    it(shape.name, { timeout: 300_000 }, async () => {
      // Unmeasured: the first document of a shape loads what it needs (KaTeX,
      // mermaid, fenced languages), and a load that lands mid-run changes
      // what is drawn.
      await countsFor(shape.build(20_000));
      const bySize: Counts[] = [];
      for (const bytes of sizes) bySize.push(await countsFor(shape.build(bytes)));
      console.log(`BENCH_COUNTS ${shape.name} ${JSON.stringify(bySize)}`);
      const [base] = bySize;
      for (const name of Object.keys(scenarios) as BudgetedScenario[]) {
        for (const counter of Object.keys(base[name]) as (keyof WorkCount)[]) {
          const budgeted = budget[shape.name][name][counter];
          expect(withinBudget(base[name][counter], budgeted), `${shape.name} ${name} ${counter} at 100 KB: ${base[name][counter]}, budget ${budgeted}`).toBe(true);
          for (const [i, counts] of bySize.entries()) {
            const label = `${shape.name} ${name} ${counter} at ${sizes[i] / 1000} KB: ${counts[name][counter]}, at 100 KB: ${base[name][counter]}`;
            expect(grewAtMost10Percent(counts[name][counter], base[name][counter]), label).toBe(true);
          }
        }
      }
    });
  }
});
