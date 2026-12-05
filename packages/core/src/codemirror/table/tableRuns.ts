import type { ChangeDesc } from "@codemirror/state";
import type { Decoration, DecorationSet } from "@codemirror/view";

import type { Span } from "../core/editedBlocks";
import { LabelCounts } from "../core/labelCounts";

/** Tables per run: few enough that looking through a run costs little, many
 *  enough that moving the runs with each edit costs a 64th of what moving
 *  the tables costs. */
const RUN = 64;

/**
 * The tables that start from `from` up to the next run's start. `labels`
 * holds every label they refer to, and `size` is at least how many there
 * are; either may still count tables since dropped, until the run is read
 * again.
 */
interface Run {
  from: number;
  size: number;
  labels: LabelCounts;
}

const referencesOf = (table: Decoration): ReadonlySet<string> =>
  table.spec.references;

/** Each table of `drawn` that starts in [from, to). */
function eachTable(
  drawn: DecorationSet,
  from: number,
  to: number,
  f: (from: number, to: number, table: Decoration) => void,
): void {
  for (
    const cursor = drawn.iter(from);
    cursor.value && cursor.from < to;
    cursor.next()
  ) {
    if (cursor.from >= from) f(cursor.from, cursor.to, cursor.value);
  }
}

/** `labels` with every label in `more`. */
function including(labels: LabelCounts, more: Iterable<string>): LabelCounts {
  let next = labels;
  for (const label of more)
    if (next.count(label) === 0) next = next.with(label, 1);
  return next;
}

/** The tables of `drawn` that start in [from, to), in runs of RUN, the
 *  first starting at `from`; one empty run when no table starts there. */
function runsIn(drawn: DecorationSet, from: number, to: number): Run[] {
  const runs: Run[] = [];
  let count = 0;
  eachTable(drawn, from, to, (start, _end, table) => {
    if (count++ % RUN === 0)
      runs.push({
        from: runs.length ? start : from,
        size: 0,
        labels: LabelCounts.empty,
      });
    const last = runs[runs.length - 1];
    last.size++;
    last.labels = including(last.labels, referencesOf(table));
  });
  return runs.length ? runs : [{ from, size: 0, labels: LabelCounts.empty }];
}

/** Where the run at `index` ends: where the next one starts. */
const endOf = (runs: readonly Run[], index: number): number =>
  runs[index + 1]?.from ?? Infinity;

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

/** `runs` moved by `changes`. Two runs land on one start only when the edit
 *  deleted all the text of the first, and its tables with it: the second
 *  takes its place. */
function mapped(runs: readonly Run[], changes: ChangeDesc): Run[] {
  const moved: Run[] = [];
  for (const run of runs) {
    const from = moved.length ? changes.mapPos(run.from) : 0;
    const next = from === run.from ? run : { ...run, from };
    if (moved[moved.length - 1]?.from === from) moved[moved.length - 1] = next;
    else moved.push(next);
  }
  return moved;
}

/** Whether every span lies inside one run, past its start. An edit that
 *  deleted the start of a run leaves it where the edit begins. */
function withinOneRun(runs: readonly Run[], spans: readonly Span[]): boolean {
  const index = lastStartingBy(runs, spans[0]?.from ?? 0);
  return spans.every(
    (span) =>
      span.from > runs[index].from && lastStartingBy(runs, span.to) === index,
  );
}

/** Counts each table of `drawn` that starts in a span of `spans` in the run
 *  it starts in: its labels, and with `added`, one more table. */
function countTablesIn(
  runs: Run[],
  drawn: DecorationSet,
  spans: readonly Span[],
  added: boolean,
): void {
  for (const span of spans) {
    eachTable(drawn, span.from, span.to + 1, (from, _to, table) => {
      const index = lastStartingBy(runs, from);
      const run = runs[index];
      runs[index] = {
        from: run.from,
        size: run.size + (added ? 1 : 0),
        labels: including(run.labels, referencesOf(table)),
      };
    });
  }
}

/** `runs` with each run that may hold more than two runs' worth of tables
 *  read again from `drawn`, and so split. */
function split(runs: Run[], drawn: DecorationSet): Run[] {
  if (runs.every((run) => run.size <= 2 * RUN)) return runs;
  return runs.flatMap((run, index) =>
    run.size <= 2 * RUN ? [run] : runsIn(drawn, run.from, endOf(runs, index)),
  );
}

/** `runs` with those that meet `span` read again from `drawn`, and so split
 *  into runs of RUN. */
function reread(runs: readonly Run[], drawn: DecorationSet, span: Span): Run[] {
  const first = firstEndingFrom(runs, span.from);
  const last = Math.max(first, lastStartingBy(runs, span.to));
  return [
    ...runs.slice(0, first),
    ...runsIn(drawn, runs[first].from, endOf(runs, last)),
    ...runs.slice(last + 1),
  ];
}

/**
 * The tables of a note in runs of up to 64 in document order, each run with
 * the labels its tables refer to. A label that gains or loses its definition
 * leads to the runs that name it, and only their tables are looked at.
 *
 * An edit moves the runs' starts, a 64th as many as there are tables. One
 * that draws no more tables than it drops, such as a key in a cell, counts
 * the tables it drew in the runs they start in. Within one run that leaves
 * as many tables as before; across runs, as when the whole note is replaced,
 * a run may take in more than it lost, and once it may hold more than two
 * runs' worth it is read again and split. An edit that draws more tables
 * than it drops reads again the runs it drew them in. Either read costs in
 * step with the tables the edit drew.
 */
export class TableRuns {
  private constructor(private readonly runs: readonly Run[]) {}

  static of(drawn: DecorationSet): TableRuns {
    return new TableRuns(runsIn(drawn, 0, Infinity));
  }

  /** How many runs there are. */
  get count(): number {
    return this.runs.length;
  }

  /** These runs after `changes`, with the tables that start in `drawnIn`,
   *  where the edit drew tables, taken in; `grew` when it drew more tables
   *  than it dropped. */
  after(
    drawn: DecorationSet,
    changes: ChangeDesc,
    drawnIn: readonly Span[],
    grew: boolean,
  ): TableRuns {
    if (changes.empty && !drawnIn.length) return this;
    let runs = changes.empty ? this.runs.slice() : mapped(this.runs, changes);
    if (grew) for (const span of drawnIn) runs = reread(runs, drawn, span);
    else {
      countTablesIn(runs, drawn, drawnIn, !withinOneRun(runs, drawnIn));
      runs = split(runs, drawn);
    }
    return new TableRuns(runs);
  }

  /** Where the tables of `drawn` that refer to one of `labels` stand. */
  referring(drawn: DecorationSet, labels: ReadonlySet<string>): Span[] {
    const wanted = [...labels];
    const spans: Span[] = [];
    this.runs.forEach((run, index) => {
      if (!wanted.some((label) => run.labels.count(label) > 0)) return;
      eachTable(drawn, run.from, endOf(this.runs, index), (from, to, table) => {
        const references = referencesOf(table);
        if (wanted.some((label) => references.has(label)))
          spans.push({ from, to });
      });
    });
    return spans;
  }
}
