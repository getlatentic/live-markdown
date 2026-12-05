/**
 * For tests and the benchmark: parse budgets that do not depend on the
 * machine's speed. CodeMirror gives each round of parse work a time budget;
 * how far a round gets then varies from run to run, and so does what the
 * readers of the tree see.
 *
 * - "never runs out": every round runs to its target;
 * - "one chunk per transaction": the round a transaction runs (CodeMirror's
 *   20 ms `Work.Apply`) stops after one chunk, as on a busy machine; longer
 *   rounds, such as a test's `ensureSyntaxTree`, still run to their target.
 */
import { ParseContext } from "@codemirror/language";

export type ParseBudget = "never runs out" | "one chunk per transaction";

/** One round of parse work; CodeMirror marks the method internal. */
type Work = (this: ParseContext, until: unknown, upto?: number) => boolean;

/** The time budget CodeMirror gives the parse a transaction runs. */
const TRANSACTION_BUDGET_MS = 20;

const deadline = (budget: ParseBudget, until: unknown): unknown => {
  if (typeof until !== "number") return until;
  return budget === "one chunk per transaction" && until === TRANSACTION_BUDGET_MS ? () => true : () => false;
};

/** Parse under `budget` until the returned function restores the clock. */
export function setParseBudget(budget: ParseBudget): () => void {
  const context = ParseContext.prototype as unknown as { work: Work };
  const work = context.work;
  context.work = function (until, upto) {
    return work.call(this, deadline(budget, until), upto);
  };
  return () => void (context.work = work);
}

/** `run`, parsing under `budget`. */
export function withParseBudget<T>(budget: ParseBudget, run: () => T): T {
  const restore = setParseBudget(budget);
  try {
    return run();
  } finally {
    restore();
  }
}
