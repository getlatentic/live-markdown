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
    type: { treeSteps: 1324, linesRead: 327, charsRead: 20736.5, collectionSteps: 579, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 1365, linesRead: 394, charsRead: 23326, collectionSteps: 587, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 3.8, linesRead: 8.3, charsRead: 125, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 1321, linesRead: 363, charsRead: 23716, collectionSteps: 590, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 81347, linesRead: 1922, charsRead: 400159, collectionSteps: 5599, domNodesAdded: 71, widgetsBuilt: 6 },
  },
  prose: {
    type: { treeSteps: 306, linesRead: 135, charsRead: 18498.5, collectionSteps: 137, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 318, linesRead: 197.2, charsRead: 23258.1, collectionSteps: 145.4, domNodesAdded: 0.1, widgetsBuilt: 0 },
    caret: { treeSteps: 2.5, linesRead: 8, charsRead: 343.3, collectionSteps: 16.1, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 308, linesRead: 171, charsRead: 20726, collectionSteps: 168, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 6896, linesRead: 352, charsRead: 341718, collectionSteps: 286, domNodesAdded: 67, widgetsBuilt: 0 },
  },
  links: {
    type: { treeSteps: 9280, linesRead: 616.4, charsRead: 72967.8, collectionSteps: 767.4, domNodesAdded: 0.1, widgetsBuilt: 0 },
    typeCut: { treeSteps: 9294, linesRead: 709, charsRead: 78558, collectionSteps: 776, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 2.5, linesRead: 11, charsRead: 279.7, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 9272, linesRead: 658, charsRead: 75211, collectionSteps: 779, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 26561, linesRead: 1200, charsRead: 437865, collectionSteps: 2918, domNodesAdded: 96, widgetsBuilt: 4 },
  },
  list: {
    type: { treeSteps: 2479, linesRead: 453, charsRead: 23145, collectionSteps: 545, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 2486, linesRead: 549, charsRead: 27272.5, collectionSteps: 553, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 7, linesRead: 14, charsRead: 512.3, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 2716.2, linesRead: 524.5, charsRead: 25534, collectionSteps: 606, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 94054, linesRead: 962, charsRead: 441412, collectionSteps: 1293, domNodesAdded: 83, widgetsBuilt: 0 },
  },
  paragraph: {
    type: { treeSteps: 754, linesRead: 537.5, charsRead: 48028.3, collectionSteps: 734.4, domNodesAdded: 0.1, widgetsBuilt: 0 },
    typeCut: { treeSteps: 1116, linesRead: 633, charsRead: 55172, collectionSteps: 742, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 1, linesRead: 14, charsRead: 946.3, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 761, linesRead: 584, charsRead: 50931, collectionSteps: 757, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 1337, linesRead: 1041, charsRead: 488303, collectionSteps: 1871, domNodesAdded: 93, widgetsBuilt: 4 },
  },
  quote: {
    type: { treeSteps: 3612, linesRead: 1000, charsRead: 87063, collectionSteps: 1271, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 3619, linesRead: 1086, charsRead: 92298.5, collectionSteps: 1279, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 5.7, linesRead: 8, charsRead: 256.3, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 3789.5, linesRead: 1058.5, charsRead: 89653.5, collectionSteps: 1313.5, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 40985, linesRead: 4003, charsRead: 659461, collectionSteps: 12867, domNodesAdded: 120, widgetsBuilt: 10 },
  },
  "unclosed-fence": {
    type: { treeSteps: 1457.8, linesRead: 300.5, charsRead: 27037.6, collectionSteps: 326.4, domNodesAdded: 0.1, widgetsBuilt: 0 },
    typeCut: { treeSteps: 1475, linesRead: 402, charsRead: 33240.5, collectionSteps: 5127, domNodesAdded: 910, widgetsBuilt: 0 },
    caret: { treeSteps: 12, linesRead: 14, charsRead: 778.3, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 1542, linesRead: 357.5, charsRead: 29762, collectionSteps: 377.5, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 2670, linesRead: 650, charsRead: 451054, collectionSteps: 1629, domNodesAdded: 101, widgetsBuilt: 0 },
  },
  tables: {
    type: { treeSteps: 641, linesRead: 103, charsRead: 4176.5, collectionSteps: 93, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 655, linesRead: 143.2, charsRead: 5673.4, collectionSteps: 101.4, domNodesAdded: 0.1, widgetsBuilt: 0 },
    caret: { treeSteps: 3, linesRead: 8, charsRead: 133, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 659, linesRead: 139, charsRead: 5596, collectionSteps: 125, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 91876, linesRead: 1251, charsRead: 473564, collectionSteps: 1153, domNodesAdded: 44, widgetsBuilt: 9 },
  },
  mermaid: {
    type: { treeSteps: 330, linesRead: 113, charsRead: 1748.5, collectionSteps: 121, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 345, linesRead: 143, charsRead: 2578, collectionSteps: 129, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 39.4, linesRead: 32.3, charsRead: 367.9, collectionSteps: 46.3, domNodesAdded: 0.8, widgetsBuilt: 0.1 },
    enter: { treeSteps: 355, linesRead: 151, charsRead: 3018, collectionSteps: 154, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 54822, linesRead: 4329, charsRead: 431710, collectionSteps: 7334, domNodesAdded: 32, widgetsBuilt: 6 },
  },
};
