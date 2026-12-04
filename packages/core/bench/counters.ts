/**
 * Deterministic work counters for one editor operation. Time varies from run
 * to run; these do not, so the budget is written in them.
 *
 * Only the synchronous work of an operation is counted: work that a timer or
 * an async render does later is taken out before the operation starts.
 */

import { markdown } from "@codemirror/lang-markdown";
import { ParseContext, syntaxTree } from "@codemirror/language";
import { EditorState, Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

export interface WorkCount {
  /** Syntax nodes entered through `Tree.iterate`. Direct cursor walks are not
   *  seen, so this undercounts. */
  nodesVisited: number;
  /** Calls to `Tree.iterate`. */
  iterateCalls: number;
  /** Document lines looked up by number or position: a scan of the text
   *  line by line, which no tree walk shows. */
  linesRead: number;
  /** DOM nodes added under the content element. */
  domNodesAdded: number;
  /** Widget roots added: CodeMirror marks a widget's DOM non-editable. */
  widgetsBuilt: number;
}

const tally = { nodesVisited: 0, iterateCalls: 0, linesRead: 0 };

type Iterate = (spec: { enter(node: unknown): unknown }) => void;

type LineLookup = (this: Text, at: number) => unknown;

/** Count `Text.line` and `Text.lineAt`. Returns the function that removes
 *  the count. */
function countLineReads(): () => void {
  const proto = Text.prototype as unknown as Record<"line" | "lineAt", LineLookup>;
  const original = { line: proto.line, lineAt: proto.lineAt };
  for (const name of ["line", "lineAt"] as const) {
    proto[name] = function (at) {
      tally.linesRead += 1;
      return original[name].call(this, at);
    };
  }
  return () => {
    Object.assign(proto, original);
  };
}

/** Count tree walks and line lookups. Returns the function that removes the
 *  counts. */
export function countWork(): () => void {
  const stopTreeWalks = countTreeWalks();
  const stopLineReads = countLineReads();
  return () => {
    stopTreeWalks();
    stopLineReads();
  };
}

/** Count `Tree.iterate` on the Tree class the markdown grammar builds. Returns
 *  the function that removes the count. */
function countTreeWalks(): () => void {
  const sample = syntaxTree(EditorState.create({ doc: "# a", extensions: [markdown()] }));
  const proto = Object.getPrototypeOf(sample) as { iterate: Iterate };
  const original = proto.iterate;
  proto.iterate = function (this: unknown, spec) {
    tally.iterateCalls += 1;
    const enter = spec.enter;
    return original.call(this, {
      ...spec,
      enter(node: unknown) {
        tally.nodesVisited += 1;
        return enter(node);
      },
    });
  };
  return () => {
    proto.iterate = original;
  };
}

/** One round of parse work; CodeMirror marks the method internal. */
type Work = (this: ParseContext, until: unknown, upto?: number) => boolean;

/** Let every parse round run to its target instead of stopping at its time
 *  budget, so how far the tree reaches after an edit does not depend on the
 *  machine's speed. Returns the function that restores the budget. */
export function parseWithoutDeadline(): () => void {
  const context = ParseContext.prototype as unknown as { work: Work };
  const work = context.work;
  context.work = function (_until, upto) {
    return work.call(this, () => false, upto);
  };
  return () => {
    context.work = work;
  };
}

function isWidgetRoot(node: Node): boolean {
  return node instanceof HTMLElement && node.contentEditable === "false";
}

/** Watches one view and attributes work to the operations it is handed. */
export class WorkMeter {
  private readonly observer: MutationObserver;
  private readonly total: WorkCount = { nodesVisited: 0, iterateCalls: 0, linesRead: 0, domNodesAdded: 0, widgetsBuilt: 0 };
  private operations = 0;

  constructor(private readonly view: EditorView) {
    this.observer = new MutationObserver(() => {});
    this.observer.observe(view.contentDOM, { childList: true, subtree: true });
  }

  /** Run `operation` and the layout read that follows it, and count both. */
  measure(operation: () => void): void {
    this.observer.takeRecords();
    const nodes = tally.nodesVisited;
    const calls = tally.iterateCalls;
    const lines = tally.linesRead;
    operation();
    (this.view as unknown as { measure(): void }).measure();
    this.total.nodesVisited += tally.nodesVisited - nodes;
    this.total.iterateCalls += tally.iterateCalls - calls;
    this.total.linesRead += tally.linesRead - lines;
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
      nodesVisited: per(this.total.nodesVisited),
      iterateCalls: per(this.total.iterateCalls),
      linesRead: per(this.total.linesRead),
      domNodesAdded: per(this.total.domNodesAdded),
      widgetsBuilt: per(this.total.widgetsBuilt),
    };
  }

  stop(): void {
    this.observer.disconnect();
  }
}
