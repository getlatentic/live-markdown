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
  /** DOM nodes the operation leaves under the content element, apart from
   *  lines the viewport took in. A key that makes its line wrap moves the
   *  viewport's edge by a line or so, as far as the fonts on the machine
   *  decide, and CodeMirror's layout pass may draw a line and take it out
   *  again before it settles; a pass that never settles fails the budget
   *  on its own. */
  domNodesAdded: number;
  /** Widget roots added: CodeMirror marks a widget's DOM non-editable. */
  widgetsBuilt: number;
}

function isWidgetRoot(node: Node): boolean {
  return node instanceof HTMLElement && node.contentEditable === "false";
}

/** The first and last line numbers of the viewport, and how many lines the
 *  document has. */
interface Shown {
  first: number;
  last: number;
  lines: number;
}

function shownLines(view: EditorView): Shown {
  const { doc } = view.state;
  return { first: doc.lineAt(view.viewport.from).number, last: doc.lineAt(view.viewport.to).number, lines: doc.lines };
}

/** Whether `node` is left out of the count: gone again, or in a line the
 *  viewport did not show before, above its first line or below its last
 *  once the lines the edit added are let in. */
function leftOut(view: EditorView, node: Node, before: Shown): boolean {
  if (!node.isConnected) return true;
  const line = view.state.doc.lineAt(view.posAtDOM(node)).number;
  return line < before.first || line > before.last + (view.state.doc.lines - before.lines);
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
    const shown = shownLines(this.view);
    const before = readsSoFar();
    operation();
    (this.view as unknown as { measure(): void }).measure();
    const after = readsSoFar();
    for (const counter of ["treeSteps", "linesRead", "charsRead", "collectionSteps"] as const) this.total[counter] += after[counter] - before[counter];
    for (const record of this.observer.takeRecords()) {
      for (const node of record.addedNodes) {
        if (leftOut(this.view, node, shown)) continue;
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
