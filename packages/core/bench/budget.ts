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
    type: { treeSteps: 1330, linesRead: 324, charsRead: 20268, collectionSteps: 579, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 1371, linesRead: 391, charsRead: 22782.5, collectionSteps: 587, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 11, linesRead: 9.6, charsRead: 176.3, collectionSteps: 9.1, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 1321, linesRead: 360, charsRead: 23284, collectionSteps: 590, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 81347, linesRead: 1916, charsRead: 400051, collectionSteps: 6111, domNodesAdded: 32, widgetsBuilt: 2 },
  },
  prose: {
    type: { treeSteps: 311, linesRead: 132, charsRead: 18050, collectionSteps: 137, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 323, linesRead: 194.2, charsRead: 22734.6, collectionSteps: 145.4, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 2.5, linesRead: 8, charsRead: 343.3, collectionSteps: 16.1, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 308, linesRead: 168, charsRead: 20358, collectionSteps: 168, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 6896, linesRead: 346, charsRead: 340714, collectionSteps: 286, domNodesAdded: 31, widgetsBuilt: 0 },
  },
  links: {
    type: { treeSteps: 9287, linesRead: 613.4, charsRead: 72698.3, collectionSteps: 767.4, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 9299, linesRead: 706, charsRead: 78213.5, collectionSteps: 776, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 2.5, linesRead: 11, charsRead: 279.7, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 9272, linesRead: 655, charsRead: 74885, collectionSteps: 779, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 26561, linesRead: 1194, charsRead: 436987, collectionSteps: 3104, domNodesAdded: 48, widgetsBuilt: 2 },
  },
  list: {
    type: { treeSteps: 2486, linesRead: 450, charsRead: 22990.5, collectionSteps: 545, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 2493, linesRead: 546, charsRead: 27043, collectionSteps: 553, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 47, linesRead: 16, charsRead: 741.3, collectionSteps: 12, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 2716.2, linesRead: 521.5, charsRead: 25360, collectionSteps: 606, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 94054, linesRead: 956, charsRead: 440996, collectionSteps: 1293, domNodesAdded: 41, widgetsBuilt: 0.5 },
  },
  paragraph: {
    type: { treeSteps: 755, linesRead: 534.5, charsRead: 47780.8, collectionSteps: 734.4, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 1117, linesRead: 630, charsRead: 54849.5, collectionSteps: 742, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 1, linesRead: 14, charsRead: 946.3, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 761, linesRead: 581, charsRead: 50697, collectionSteps: 757, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 1337, linesRead: 1035, charsRead: 487701, collectionSteps: 1871, domNodesAdded: 49, widgetsBuilt: 2 },
  },
  quote: {
    type: { treeSteps: 3618, linesRead: 997, charsRead: 86787.5, collectionSteps: 1271, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 3625, linesRead: 1083, charsRead: 91948, collectionSteps: 1279, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 26, linesRead: 10, charsRead: 562.8, collectionSteps: 10.5, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 3789.5, linesRead: 1055.5, charsRead: 89357.5, collectionSteps: 1313.5, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 150217, linesRead: 8976, charsRead: 1589763, collectionSteps: 85360, domNodesAdded: 62, widgetsBuilt: 6 },
  },
  "unclosed-fence": {
    type: { treeSteps: 1451.8, linesRead: 295.5, charsRead: 26687.1, collectionSteps: 323.4, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 1469, linesRead: 397, charsRead: 32765, collectionSteps: 5124, domNodesAdded: 910, widgetsBuilt: 0 },
    caret: { treeSteps: 12, linesRead: 14, charsRead: 778.3, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 1542, linesRead: 354.5, charsRead: 29552, collectionSteps: 377.5, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 2670, linesRead: 644, charsRead: 450524, collectionSteps: 1629, domNodesAdded: 53, widgetsBuilt: 0 },
  },
  tables: {
    type: { treeSteps: 646, linesRead: 100, charsRead: 4004, collectionSteps: 97, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 660, linesRead: 140.2, charsRead: 5425.9, collectionSteps: 105.4, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 3, linesRead: 8, charsRead: 133, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 659, linesRead: 136, charsRead: 5412, collectionSteps: 129, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 91876, linesRead: 1245, charsRead: 473112, collectionSteps: 2247, domNodesAdded: 22, widgetsBuilt: 3 },
  },
  mermaid: {
    type: { treeSteps: 336, linesRead: 110, charsRead: 1630, collectionSteps: 121, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 351, linesRead: 140, charsRead: 2384.5, collectionSteps: 129, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 39.4, linesRead: 32.3, charsRead: 367.9, collectionSteps: 47.7, domNodesAdded: 0.6, widgetsBuilt: 0.1 },
    enter: { treeSteps: 355, linesRead: 148, charsRead: 2870, collectionSteps: 154, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 54822, linesRead: 4323, charsRead: 431366, collectionSteps: 7334, domNodesAdded: 18, widgetsBuilt: 2 },
  },
};
