/**
 * Milliseconds, for information: `pnpm bench`. Each corpus shape at three
 * sizes, in bare CodeMirror (the markdown grammar, its tree forced complete)
 * and in the full editor, with the same operations in the same places.
 * Timing varies from run to run, so nothing here passes or fails; the budget
 * test holds the counters instead.
 *
 * `VITE_BENCH_SHAPES=mixed,list pnpm bench` runs only those shapes.
 */

import { it } from "vitest";

import { corpus, type CorpusDoc } from "./corpus";
import { caretMoves, enter, fenceOpenClose, openEditor, paste, percentile, typing, type Plan, type Scenario, type Surface } from "./scenarios";

const sizes = [100_000, 1_000_000, 2_000_000] as const;
const surfaces: readonly Surface[] = ["bare", "full"];

const plans: readonly { scenario: Scenario; plan: Plan }[] = [
  { scenario: typing, plan: { operations: 200, warmUp: 20 } },
  { scenario: caretMoves, plan: { operations: 120, warmUp: 10 } },
  { scenario: enter, plan: { operations: 20, warmUp: 2 } },
  { scenario: paste, plan: { operations: 3, warmUp: 1 } },
  { scenario: fenceOpenClose, plan: { operations: 3, warmUp: 1 } },
];

const wanted = (import.meta.env.VITE_BENCH_SHAPES as string | undefined)?.split(",");

interface Row {
  shape: string;
  size: string;
  surface: Surface;
  cells: string[];
}

async function timeOne(doc: CorpusDoc, surface: Surface): Promise<string[]> {
  const editor = await openEditor(doc.text, surface);
  try {
    const cells = [editor.createMs, editor.firstPaintMs, editor.parsedMs].map((ms) => ms.toFixed(0));
    for (const { scenario, plan } of plans) {
      const { ms } = await scenario.run(editor.view, doc, plan);
      cells.push(`${percentile(ms, 50)} / ${percentile(ms, 95)} / ${percentile(ms, 99)}`);
    }
    return cells;
  } finally {
    editor.destroy();
  }
}

function table(rows: readonly Row[]): string {
  const header = ["Shape", "Size", "Surface", "Create", "First paint", "Parsed", ...plans.map(({ scenario }) => `${scenario.name} p50 / p95 / p99`)];
  const lines = [header, header.map(() => "---"), ...rows.map((row) => [row.shape, row.size, row.surface, ...row.cells])];
  return lines.map((cells) => `| ${cells.join(" | ")} |`).join("\n");
}

it("times every shape, size and surface", { timeout: 3_600_000 }, async () => {
  const rows: Row[] = [];
  for (const shape of corpus) {
    if (wanted && !wanted.includes(shape.name)) continue;
    // The first document of a shape loads what it needs; that load is not
    // what is being timed.
    await timeOne(shape.build(20_000), "full");
    for (const bytes of sizes) {
      const doc = shape.build(bytes);
      for (const surface of surfaces) rows.push({ shape: shape.name, size: `${bytes / 1000} KB`, surface, cells: await timeOne(doc, surface) });
    }
  }
  console.log(`Milliseconds; operations p50 / p95 / p99.\n\n${table(rows)}`);
});
