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
    type: { nodesVisited: 201, iterateCalls: 9, linesRead: 272, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { nodesVisited: 0, iterateCalls: 0, linesRead: 8.3, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { nodesVisited: 201, iterateCalls: 9, linesRead: 310, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { nodesVisited: 21001, iterateCalls: 20, linesRead: 5914, domNodesAdded: 79, widgetsBuilt: 6 },
  },
  prose: {
    type: { nodesVisited: 46, iterateCalls: 5, linesRead: 136, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { nodesVisited: 0, iterateCalls: 0, linesRead: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { nodesVisited: 46, iterateCalls: 5, linesRead: 174, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { nodesVisited: 3107, iterateCalls: 10, linesRead: 356, domNodesAdded: 67, widgetsBuilt: 0 },
  },
  links: {
    type: { nodesVisited: 797, iterateCalls: 5, linesRead: 403, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { nodesVisited: 0, iterateCalls: 0, linesRead: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { nodesVisited: 797, iterateCalls: 5, linesRead: 441, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { nodesVisited: 5598, iterateCalls: 10, linesRead: 1026, domNodesAdded: 99, widgetsBuilt: 4 },
  },
  list: {
    type: { nodesVisited: 297, iterateCalls: 5, linesRead: 455, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { nodesVisited: 0, iterateCalls: 0, linesRead: 11, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { nodesVisited: 320, iterateCalls: 5, linesRead: 523.5, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { nodesVisited: 35883, iterateCalls: 10, linesRead: 1061, domNodesAdded: 83, widgetsBuilt: 0 },
  },
  paragraph: {
    type: { nodesVisited: 265, iterateCalls: 5, linesRead: 368, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { nodesVisited: 0, iterateCalls: 0, linesRead: 14, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { nodesVisited: 270, iterateCalls: 5, linesRead: 419, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { nodesVisited: 482, iterateCalls: 10, linesRead: 877, domNodesAdded: 93, widgetsBuilt: 4 },
  },
  "unclosed-fence": {
    type: { nodesVisited: 11, iterateCalls: 5, linesRead: 297, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { nodesVisited: 0, iterateCalls: 0, linesRead: 11, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { nodesVisited: 11, iterateCalls: 5, linesRead: 351.5, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { nodesVisited: 22, iterateCalls: 10, linesRead: 664, domNodesAdded: 103, widgetsBuilt: 0 },
  },
  tables: {
    type: { nodesVisited: 72, iterateCalls: 11, linesRead: 104, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { nodesVisited: 0, iterateCalls: 0, linesRead: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { nodesVisited: 72, iterateCalls: 11, linesRead: 144, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { nodesVisited: 4568, iterateCalls: 23, linesRead: 3053, domNodesAdded: 44, widgetsBuilt: 9 },
  },
  mermaid: {
    type: { nodesVisited: 46, iterateCalls: 9, linesRead: 104, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { nodesVisited: 6.1, iterateCalls: 0.9, linesRead: 30.8, domNodesAdded: 0.8, widgetsBuilt: 0.1 },
    enter: { nodesVisited: 46, iterateCalls: 9, linesRead: 144, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { nodesVisited: 9624, iterateCalls: 19, linesRead: 8622, domNodesAdded: 35, widgetsBuilt: 6 },
  },
};
