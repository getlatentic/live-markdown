/**
 * Deterministic work counters for one editor operation. Time varies from run
 * to run; these do not, so the budget is written in them.
 *
 * Only the synchronous work of an operation is counted: work that a timer or
 * an async render does later is taken out before the operation starts.
 */

import type { EditorView } from "@codemirror/view";

import { readsSoFar, type Reads } from "../src/codemirror/core/workCounters";

export interface WorkCount extends Reads {
  /** DOM nodes added under the content element. */
  domNodesAdded: number;
  /** Widget roots added: CodeMirror marks a widget's DOM non-editable. */
  widgetsBuilt: number;
}

function isWidgetRoot(node: Node): boolean {
  return node instanceof HTMLElement && node.contentEditable === "false";
}

/** Watches one view and attributes work to the operations it is handed. */
export class WorkMeter {
  private readonly observer: MutationObserver;
  private readonly total: WorkCount = { treeSteps: 0, linesRead: 0, charsRead: 0, collectionSteps: 0, domNodesAdded: 0, widgetsBuilt: 0 };
  private operations = 0;

  constructor(private readonly view: EditorView) {
    this.observer = new MutationObserver(() => {});
    this.observer.observe(view.contentDOM, { childList: true, subtree: true });
  }

  /** Run `operation` and the layout read that follows it, and count both. */
  measure(operation: () => void): void {
    this.observer.takeRecords();
    const before = readsSoFar();
    operation();
    (this.view as unknown as { measure(): void }).measure();
    const after = readsSoFar();
    for (const counter of ["treeSteps", "linesRead", "charsRead", "collectionSteps"] as const) this.total[counter] += after[counter] - before[counter];
    for (const record of this.observer.takeRecords()) {
      for (const node of record.addedNodes) {
        this.total.domNodesAdded += 1;
        if (isWidgetRoot(node)) this.total.widgetsBuilt += 1;
      }
    }
    this.operations += 1;
  }

  /** The mean count per operation, to one decimal. */
  perOperation(): WorkCount {
    const per = (n: number) => Math.round((n / Math.max(1, this.operations)) * 10) / 10;
    return {
      treeSteps: per(this.total.treeSteps),
      linesRead: per(this.total.linesRead),
      charsRead: per(this.total.charsRead),
      collectionSteps: per(this.total.collectionSteps),
      domNodesAdded: per(this.total.domNodesAdded),
      widgetsBuilt: per(this.total.widgetsBuilt),
    };
  }

  stop(): void {
    this.observer.disconnect();
  }
}
