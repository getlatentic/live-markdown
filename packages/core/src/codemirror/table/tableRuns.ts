import type { ChangeDesc } from "@codemirror/state";
import type { Decoration, DecorationSet } from "@codemirror/view";

import type { Span } from "../core/editedBlocks";
import { LabelCounts } from "../core/labelCounts";

/** Tables per run: few enough that reading a run again costs little, many
 *  enough that moving the runs with each edit costs a 64th of what moving
 *  the tables costs. */
const RUN = 64;

/** The tables that start from `from` up to the next run's start, by the
 *  labels they refer to. */
interface Run {
  from: number;
  labels: LabelCounts;
}

const referencesOf = (table: Decoration): ReadonlySet<string> => table.spec.references;

/** Each table of `drawn` that starts in [from, to). */
function eachTable(drawn: DecorationSet, from: number, to: number, f: (from: number, to: number, table: Decoration) => void): void {
  for (const cursor = drawn.iter(from); cursor.value && cursor.from < to; cursor.next()) {
    if (cursor.from >= from) f(cursor.from, cursor.to, cursor.value);
  }
}

/** The tables of `drawn` that start in [from, to), in runs, the first
 *  starting at `from`; none when no table starts there. */
function runsIn(drawn: DecorationSet, from: number, to: number): Run[] {
  const runs: Run[] = [];
  let count = 0;
  eachTable(drawn, from, to, (start, _end, table) => {
    if (count % RUN === 0) runs.push({ from: runs.length ? start : from, labels: LabelCounts.empty });
    const run = runs[runs.length - 1];
    for (const label of referencesOf(table)) run.labels = run.labels.with(label, run.labels.count(label) + 1);
    count++;
  });
  return runs;
}

/** Where the run at `index` ends: where the next one starts. */
const endOf = (runs: readonly Run[], index: number): number => runs[index + 1]?.from ?? Infinity;

/** The first run that ends at `pos` or after it. */
function firstEndingFrom(runs: readonly Run[], pos: number): number {
  let low = 0;
  let high = runs.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (endOf(runs, mid) >= pos) high = mid;
    else low = mid + 1;
  }
  return low;
}

/** The last run that starts at `pos` or before it. */
function lastStartingBy(runs: readonly Run[], pos: number): number {
  let low = 0;
  let high = runs.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (runs[mid].from <= pos) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** `runs` with those that meet `span` read again from `drawn`. A region
 *  left with no table joins the run before it. */
function reread(runs: readonly Run[], drawn: DecorationSet, span: Span): Run[] {
  const first = firstEndingFrom(runs, span.from);
  const last = Math.max(first, lastStartingBy(runs, span.to));
  const fresh = runsIn(drawn, runs[first].from, endOf(runs, last));
  if (!fresh.length && first === 0) fresh.push({ from: 0, labels: LabelCounts.empty });
  return [...runs.slice(0, first), ...fresh, ...runs.slice(last + 1)];
}

/**
 * The tables of a note in runs of up to 64 in document order, each run with
 * the labels its tables refer to. A label that gains or loses its definition
 * leads to the runs that name it, and only their tables are looked at. An
 * edit moves the runs' starts, a 64th as many as there are tables, and reads
 * again only the runs whose tables it changed.
 */
export class TableRuns {
  private constructor(private readonly runs: readonly Run[]) {}

  static of(drawn: DecorationSet): TableRuns {
    const runs = runsIn(drawn, 0, Infinity);
    return new TableRuns(runs.length ? runs : [{ from: 0, labels: LabelCounts.empty }]);
  }

  /** These runs after `changes`, with those that meet a span of `touched`,
   *  where tables were dropped or taken in, read again from `drawn`. */
  after(drawn: DecorationSet, changes: ChangeDesc, touched: readonly Span[]): TableRuns {
    let runs = changes.empty ? this.runs : this.runs.map((run, i) => (i === 0 ? run : { ...run, from: changes.mapPos(run.from) }));
    for (const span of touched) runs = reread(runs, drawn, span);
    return runs === this.runs ? this : new TableRuns(runs);
  }

  /** Where the tables of `drawn` that refer to one of `labels` stand. */
  referring(drawn: DecorationSet, labels: ReadonlySet<string>): Span[] {
    const wanted = [...labels];
    const spans: Span[] = [];
    this.runs.forEach((run, index) => {
      if (!wanted.some((label) => run.labels.count(label) > 0)) return;
      eachTable(drawn, run.from, endOf(this.runs, index), (from, to, table) => {
        const references = referencesOf(table);
        if (wanted.some((label) => references.has(label))) spans.push({ from, to });
      });
    });
    return spans;
  }
}
