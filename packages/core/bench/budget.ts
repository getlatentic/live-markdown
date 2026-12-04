/**
 * The work each operation did at 100 KB when the budget was last set, per
 * corpus shape, measured in WebKit on macOS. A run may use up to twice this:
 * fonts and line wrapping differ between machines and change what is on
 * screen, but not by half. A count set to zero must stay zero. Growth with
 * the document's size is checked against the run's own 100 KB counts, not
 * against these.
 *
 * To set it again after a deliberate change, run the budget test and copy the
 * first object of each `BENCH_COUNTS` line it logs.
 */
import type { WorkCount } from "./counters";

export type BudgetedScenario = "type" | "typeCut" | "caret" | "enter" | "paste";

export const budget: Record<string, Record<BudgetedScenario, WorkCount>> = {
  mixed: {
    type: { treeSteps: 1297, linesRead: 326, charsRead: 2694.5, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 1338, linesRead: 395, charsRead: 2794.5, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 3.8, linesRead: 8.3, charsRead: 0, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 1328, linesRead: 364, charsRead: 3754, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 81655, linesRead: 3720, charsRead: 172477, domNodesAdded: 79, widgetsBuilt: 6 },
  },
  prose: {
    type: { treeSteps: 282, linesRead: 130, charsRead: 8191.5, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 294, linesRead: 192.2, charsRead: 8291.5, domNodesAdded: 0.1, widgetsBuilt: 0 },
    caret: { treeSteps: 2.5, linesRead: 8, charsRead: 0, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 308, linesRead: 168, charsRead: 9238, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 6896, linesRead: 346, charsRead: 118619, domNodesAdded: 67, widgetsBuilt: 0 },
  },
  links: {
    type: { treeSteps: 9244, linesRead: 611.4, charsRead: 14704.5, domNodesAdded: 0.1, widgetsBuilt: 0 },
    typeCut: { treeSteps: 9258, linesRead: 704, charsRead: 14804.5, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 2.5, linesRead: 11, charsRead: 0, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 9272, linesRead: 655, charsRead: 15573, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 26561, linesRead: 1374, charsRead: 129910, domNodesAdded: 96, widgetsBuilt: 4 },
  },
  list: {
    type: { treeSteps: 2459, linesRead: 448, charsRead: 6568.5, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 2466, linesRead: 544, charsRead: 6668.5, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 7, linesRead: 14, charsRead: 0, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 2716.2, linesRead: 522.5, charsRead: 7265, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 94054, linesRead: 1041, charsRead: 209579, domNodesAdded: 83, widgetsBuilt: 0 },
  },
  paragraph: {
    type: { treeSteps: 736, linesRead: 532.5, charsRead: 11736.5, domNodesAdded: 0.1, widgetsBuilt: 0 },
    typeCut: { treeSteps: 1098, linesRead: 628, charsRead: 11836.5, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 1, linesRead: 14, charsRead: 0, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 761, linesRead: 581, charsRead: 12443, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 1337, linesRead: 1169, charsRead: 222672, domNodesAdded: 93, widgetsBuilt: 4 },
  },
  quote: {
    type: { treeSteps: 3559, linesRead: 996, charsRead: 9144, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 3566, linesRead: 1082, charsRead: 9269, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 5.7, linesRead: 8, charsRead: 0, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 3789.5, linesRead: 1057.5, charsRead: 10717.5, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 40985, linesRead: 6342, charsRead: 314015, domNodesAdded: 120, widgetsBuilt: 10 },
  },
  "unclosed-fence": {
    type: { treeSteps: 1465.6, linesRead: 294.5, charsRead: 10345.5, domNodesAdded: 0.1, widgetsBuilt: 0 },
    typeCut: { treeSteps: 1478, linesRead: 396, charsRead: 20461.5, domNodesAdded: 910, widgetsBuilt: 0 },
    caret: { treeSteps: 13, linesRead: 14, charsRead: 0, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 1546.1, linesRead: 354.5, charsRead: 10890, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 2671.5, linesRead: 644, charsRead: 219810, domNodesAdded: 101, widgetsBuilt: 0 },
  },
  tables: {
    type: { treeSteps: 630, linesRead: 98, charsRead: 1189.5, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 644, linesRead: 138.2, charsRead: 1289.5, domNodesAdded: 0.1, widgetsBuilt: 0 },
    caret: { treeSteps: 3, linesRead: 8, charsRead: 0, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 659, linesRead: 136, charsRead: 1784, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 91876, linesRead: 2688, charsRead: 265628, domNodesAdded: 44, widgetsBuilt: 9 },
  },
  mermaid: {
    type: { treeSteps: 318, linesRead: 108, charsRead: 505.5, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 333, linesRead: 138, charsRead: 605.5, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 39.4, linesRead: 32.8, charsRead: 101.6, domNodesAdded: 0.8, widgetsBuilt: 0.1 },
    enter: { treeSteps: 355, linesRead: 148, charsRead: 979, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 54851, linesRead: 7367, charsRead: 214732, domNodesAdded: 34, widgetsBuilt: 6 },
  },
};
