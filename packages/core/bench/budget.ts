/**
 * The work each operation did at 100 KB when the budget was last set, per
 * corpus shape, measured in WebKit on macOS. A run may use up to twice this,
 * plus 2: fonts and line wrapping differ between machines and change what is
 * on screen, but not by half. Growth with the document's size is checked
 * against the run's own 100 KB counts, not against these.
 *
 * To set it again after a deliberate change, run the budget test and copy the
 * first object of each `BENCH_COUNTS` line it logs.
 */
import type { WorkCount } from "./counters";

export type BudgetedScenario = "type" | "caret" | "enter" | "paste";

export const budget: Record<string, Record<BudgetedScenario, WorkCount>> = {
  mixed: {
    type: { nodesVisited: 197, iterateCalls: 9, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { nodesVisited: 0, iterateCalls: 0, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { nodesVisited: 197, iterateCalls: 9, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { nodesVisited: 20993, iterateCalls: 20, domNodesAdded: 79, widgetsBuilt: 6 },
  },
  prose: {
    type: { nodesVisited: 42, iterateCalls: 5, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { nodesVisited: 0, iterateCalls: 0, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { nodesVisited: 42, iterateCalls: 5, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { nodesVisited: 3099, iterateCalls: 10, domNodesAdded: 67, widgetsBuilt: 0 },
  },
  links: {
    type: { nodesVisited: 793, iterateCalls: 5, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { nodesVisited: 0, iterateCalls: 0, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { nodesVisited: 793, iterateCalls: 5, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { nodesVisited: 5590, iterateCalls: 10, domNodesAdded: 99, widgetsBuilt: 4 },
  },
  list: {
    type: { nodesVisited: 285, iterateCalls: 5, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { nodesVisited: 0, iterateCalls: 0, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { nodesVisited: 308, iterateCalls: 5, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { nodesVisited: 35859, iterateCalls: 10, domNodesAdded: 83, widgetsBuilt: 0 },
  },
  paragraph: {
    type: { nodesVisited: 265, iterateCalls: 5, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { nodesVisited: 0, iterateCalls: 0, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { nodesVisited: 270, iterateCalls: 5, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { nodesVisited: 482, iterateCalls: 10, domNodesAdded: 93, widgetsBuilt: 4 },
  },
  "unclosed-fence": {
    type: { nodesVisited: 11, iterateCalls: 5, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { nodesVisited: 0, iterateCalls: 0, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { nodesVisited: 11, iterateCalls: 5, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { nodesVisited: 22, iterateCalls: 10, domNodesAdded: 103, widgetsBuilt: 0 },
  },
  tables: {
    type: { nodesVisited: 68, iterateCalls: 11, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { nodesVisited: 0, iterateCalls: 0, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { nodesVisited: 68, iterateCalls: 11, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { nodesVisited: 4560, iterateCalls: 23, domNodesAdded: 44, widgetsBuilt: 9 },
  },
  mermaid: {
    type: { nodesVisited: 42, iterateCalls: 9, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { nodesVisited: 6.1, iterateCalls: 0.9, domNodesAdded: 0.8, widgetsBuilt: 0.1 },
    enter: { nodesVisited: 42, iterateCalls: 9, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { nodesVisited: 9616, iterateCalls: 19, domNodesAdded: 35, widgetsBuilt: 6 },
  },
};
