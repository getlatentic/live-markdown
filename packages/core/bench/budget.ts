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
    type: { treeSteps: 1290, linesRead: 327, charsRead: 20735.5, collectionSteps: 559, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 1331, linesRead: 394, charsRead: 23325, collectionSteps: 567, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 3.8, linesRead: 8.3, charsRead: 125, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 1321, linesRead: 364, charsRead: 23930, collectionSteps: 590, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 81347, linesRead: 1924, charsRead: 400191, collectionSteps: 3335, domNodesAdded: 71, widgetsBuilt: 6 },
  },
  prose: {
    type: { treeSteps: 282, linesRead: 135, charsRead: 18497.5, collectionSteps: 135, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 294, linesRead: 197.2, charsRead: 23257.1, collectionSteps: 143.4, domNodesAdded: 0.1, widgetsBuilt: 0 },
    caret: { treeSteps: 2.5, linesRead: 8, charsRead: 343.3, collectionSteps: 16.1, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 308, linesRead: 172, charsRead: 20908, collectionSteps: 168, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 6896, linesRead: 354, charsRead: 342032, collectionSteps: 286, domNodesAdded: 67, widgetsBuilt: 0 },
  },
  links: {
    type: { treeSteps: 9245, linesRead: 616.4, charsRead: 72966.8, collectionSteps: 744.4, domNodesAdded: 0.1, widgetsBuilt: 0 },
    typeCut: { treeSteps: 9259, linesRead: 709, charsRead: 78557, collectionSteps: 753, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 2.5, linesRead: 11, charsRead: 279.7, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 9272, linesRead: 659, charsRead: 75372, collectionSteps: 777, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 26561, linesRead: 1202, charsRead: 438137, collectionSteps: 2730, domNodesAdded: 96, widgetsBuilt: 4 },
  },
  list: {
    type: { treeSteps: 2459, linesRead: 453, charsRead: 23144, collectionSteps: 540, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 2466, linesRead: 549, charsRead: 27271.5, collectionSteps: 548, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 7, linesRead: 14, charsRead: 512.3, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 2716.2, linesRead: 525.5, charsRead: 25618, collectionSteps: 606, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 94054, linesRead: 964, charsRead: 441530, collectionSteps: 1293, domNodesAdded: 83, widgetsBuilt: 0 },
  },
  paragraph: {
    type: { treeSteps: 736, linesRead: 537.5, charsRead: 48027.3, collectionSteps: 724.4, domNodesAdded: 0.1, widgetsBuilt: 0 },
    typeCut: { treeSteps: 1098, linesRead: 633, charsRead: 55171, collectionSteps: 732, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 1, linesRead: 14, charsRead: 946.3, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 761, linesRead: 585, charsRead: 51046, collectionSteps: 757, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 1337, linesRead: 1043, charsRead: 488483, collectionSteps: 1871, domNodesAdded: 93, widgetsBuilt: 4 },
  },
  quote: {
    type: { treeSteps: 3554, linesRead: 1000, charsRead: 87062, collectionSteps: 1250, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 3561, linesRead: 1086, charsRead: 92297.5, collectionSteps: 1258, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 5.7, linesRead: 8, charsRead: 256.3, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 3789.5, linesRead: 1059.5, charsRead: 89798.5, collectionSteps: 1305.5, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 40985, linesRead: 4005, charsRead: 659701, collectionSteps: 10601, domNodesAdded: 120, widgetsBuilt: 10 },
  },
  "unclosed-fence": {
    type: { treeSteps: 1454.6, linesRead: 300.5, charsRead: 27036.6, collectionSteps: 323.4, domNodesAdded: 0.1, widgetsBuilt: 0 },
    typeCut: { treeSteps: 1466, linesRead: 402, charsRead: 33239.5, collectionSteps: 5124, domNodesAdded: 910, widgetsBuilt: 0 },
    caret: { treeSteps: 13, linesRead: 14, charsRead: 778.3, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 1546.1, linesRead: 358.5, charsRead: 29865, collectionSteps: 377.5, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 2671.5, linesRead: 652, charsRead: 451210, collectionSteps: 1629, domNodesAdded: 101, widgetsBuilt: 0 },
  },
  tables: {
    type: { treeSteps: 632, linesRead: 103, charsRead: 4175.5, collectionSteps: 87, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 646, linesRead: 143.2, charsRead: 5672.4, collectionSteps: 95.4, domNodesAdded: 0.1, widgetsBuilt: 0 },
    caret: { treeSteps: 3, linesRead: 8, charsRead: 133, collectionSteps: 8, domNodesAdded: 0, widgetsBuilt: 0 },
    enter: { treeSteps: 659, linesRead: 140, charsRead: 5686, collectionSteps: 121, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 91876, linesRead: 1253, charsRead: 473694, collectionSteps: 183, domNodesAdded: 44, widgetsBuilt: 9 },
  },
  mermaid: {
    type: { treeSteps: 319, linesRead: 113, charsRead: 1747.5, collectionSteps: 111, domNodesAdded: 0, widgetsBuilt: 0 },
    typeCut: { treeSteps: 334, linesRead: 143, charsRead: 2577, collectionSteps: 119, domNodesAdded: 0, widgetsBuilt: 0 },
    caret: { treeSteps: 39.4, linesRead: 32.3, charsRead: 367.9, collectionSteps: 45.7, domNodesAdded: 0.8, widgetsBuilt: 0.1 },
    enter: { treeSteps: 355, linesRead: 152, charsRead: 3090, collectionSteps: 146, domNodesAdded: 1, widgetsBuilt: 0 },
    paste: { treeSteps: 54822, linesRead: 4331, charsRead: 431804, collectionSteps: 2252, domNodesAdded: 32, widgetsBuilt: 6 },
  },
};
