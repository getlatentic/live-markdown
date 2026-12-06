/**
 * Editor operations the benchmark runs, each measured through a `WorkMeter`
 * and timed. A scenario puts the caret where it needs it outside the meter, so
 * only the operation itself is counted.
 */

import { defaultKeymap } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView, keymap, runScopeHandlers } from "@codemirror/view";

import { withParseBudget } from "../src/codemirror/core/parseBudget";
import { mathTypesettingSettled } from "../src/codemirror/math/mathWidget";
import { createMarkdownEditor } from "../src/createMarkdownEditor";
import { type CorpusDoc } from "./corpus";
import { WorkMeter, type WorkCount } from "./counters";

export type Surface = "full" | "bare";

export interface OpenEditor {
  readonly view: EditorView;
  /** Construction up to the first layout read. */
  readonly createMs: number;
  /** From construction to the first painted frame. */
  readonly firstPaintMs: number;
  /** From construction until the syntax tree covers the document. */
  readonly parsedMs: number;
  destroy(): void;
}

export interface ScenarioResult {
  readonly work: WorkCount;
  readonly ms: readonly number[];
}

/** How many operations to measure, after how many unmeasured ones, and what
 *  to wait for between them. */
export interface Plan {
  readonly operations: number;
  readonly warmUp: number;
  /** Runs before each operation. Default: a frame every ten operations, so
   *  scheduled work keeps up as it would between real keystrokes. */
  readonly between?: (view: EditorView, step: number) => Promise<void>;
}

export interface Scenario {
  readonly name: string;
  run(view: EditorView, doc: CorpusDoc, plan: Plan): Promise<ScenarioResult>;
}

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function host(): HTMLElement {
  const element = document.createElement("div");
  element.style.cssText = "width:800px;height:900px";
  document.body.appendChild(element);
  return element;
}

function layout(view: EditorView): void {
  (view as unknown as { measure(): void }).measure();
}

/** Resolves once the installed syntax tree covers the document. */
export async function treeCovers(view: EditorView, timeoutMs = 120_000): Promise<void> {
  const start = performance.now();
  while (syntaxTree(view.state).length < view.state.doc.length) {
    if (performance.now() - start > timeoutMs) throw new Error("the syntax tree never covered the document");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Open `text` in the full editor, or in bare CodeMirror: the markdown
 *  grammar and the default keys, with the tree forced complete as the full
 *  editor's `parseToEnd` keeps it. */
export async function openEditor(text: string, surface: Surface): Promise<OpenEditor> {
  const parent = host();
  const start = performance.now();
  let view: EditorView;
  let destroyEditor: () => void;
  if (surface === "full") {
    const editor = createMarkdownEditor(parent, { value: text, onChange: () => {} });
    view = editor.view;
    destroyEditor = () => editor.destroy();
  } else {
    const extensions = [markdown({ base: markdownLanguage }), keymap.of(defaultKeymap)];
    view = new EditorView({ parent, state: EditorState.create({ doc: text, extensions }) });
    destroyEditor = () => view.destroy();
  }
  // The editor fills its host and scrolls itself, as a host app mounts it.
  view.dom.style.height = "100%";
  layout(view);
  const createMs = performance.now() - start;
  await frame();
  const firstPaintMs = performance.now() - start;
  if (surface === "bare") {
    ensureSyntaxTree(view.state, text.length, 120_000);
    view.dispatch({});
  }
  await treeCovers(view);
  const parsedMs = performance.now() - start;
  return {
    view,
    createMs,
    firstPaintMs,
    parsedMs,
    destroy() {
      destroyEditor();
      parent.remove();
    },
  };
}

const inView = (view: EditorView, at: number) => view.visibleRanges.some((range) => range.from <= at && at <= range.to);

/** Resolves once the math and diagrams on screen are drawn: a placeholder
 *  has another height, and so another set of lines in view. */
async function rendered(view: EditorView, timeoutMs = 60_000): Promise<void> {
  const start = performance.now();
  await mathTypesettingSettled();
  while (view.contentDOM.querySelector(".cm-mermaid-block--pending")) {
    if (performance.now() - start > timeoutMs) throw new Error("a diagram never finished rendering");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** Put the caret at `at` and scroll until its line is drawn and what is on
 *  screen has rendered. One scroll can miss: the heights of lines never drawn
 *  are estimates until they are. */
async function showCaretAt(view: EditorView, at: number): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    view.dispatch({ selection: EditorSelection.cursor(at), effects: EditorView.scrollIntoView(at, { y: "center" }) });
    await frame();
    await frame();
    await rendered(view);
    await frame();
    if (inView(view, at)) return;
  }
  throw new Error(`position ${at} never came into view`);
}

const everyTenthFrame = async (_view: EditorView, step: number) => {
  if (step % 10 === 0) await frame();
};

/** Run `step` `warmUp + operations` times, measuring the last `operations`. */
async function repeat(view: EditorView, plan: Plan, step: (k: number) => void): Promise<ScenarioResult> {
  const between = plan.between ?? everyTenthFrame;
  const meter = new WorkMeter(view);
  const ms: number[] = [];
  for (let k = 0; k < plan.warmUp + plan.operations; k += 1) {
    await between(view, k);
    if (k < plan.warmUp) {
      step(k);
      layout(view);
    } else {
      const start = performance.now();
      meter.measure(() => step(k));
      ms.push(performance.now() - start);
    }
  }
  meter.stop();
  return { work: meter.perOperation(), ms };
}

export const typing: Scenario = {
  name: "type",
  async run(view, doc, plan) {
    await showCaretAt(view, doc.typeAt);
    return repeat(view, plan, () => {
      const head = view.state.selection.main.head;
      view.dispatch({
        changes: { from: head, insert: "x" },
        selection: EditorSelection.cursor(head + 1),
        userEvent: "input.type",
      });
    });
  },
};

/**
 * Typing on a machine too busy to keep up: the parse a key runs stops after
 * one chunk, short of the edit, and the parse that catches up and hands its
 * tree to the state is part of the operation. What the editor reads to bring
 * itself up to date then is counted, however the work splits between them.
 */
export const typingCutShort: Scenario = {
  name: "type, parse cut short",
  async run(view, doc, plan) {
    await showCaretAt(view, doc.typeAt);
    return repeat(view, plan, () => {
      const head = view.state.selection.main.head;
      withParseBudget("one chunk per transaction", () =>
        view.dispatch({ changes: { from: head, insert: "x" }, selection: EditorSelection.cursor(head + 1), userEvent: "input.type" }),
      );
      ensureSyntaxTree(view.state, view.state.doc.length, Infinity);
      view.dispatch({});
    });
  },
};

export const caretMoves: Scenario = {
  name: "caret",
  async run(view, doc, plan) {
    await showCaretAt(view, doc.typeAt);
    const first = view.state.doc.lineAt(doc.typeAt).number;
    return repeat(view, plan, (k) => {
      const line = view.state.doc.line(first + (k % 30));
      view.dispatch({ selection: EditorSelection.cursor(line.from), userEvent: "select" });
    });
  },
};

/** Enter through the editor's own key handling, at the end of the line the
 *  caret was put on: a list item continues the list, a paragraph splits. */
export const enter: Scenario = {
  name: "enter",
  async run(view, doc, plan) {
    const lineNumber = view.state.doc.lineAt(doc.typeAt).number;
    await showCaretAt(view, doc.typeAt);
    return repeat(view, plan, () => {
      // Back to the end of the same line each time, so every Enter splits text
      // rather than leaving an empty item.
      const line = view.state.doc.line(lineNumber);
      view.dispatch({ selection: EditorSelection.cursor(line.to) });
      const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
      if (!runScopeHandlers(view, event, "editor")) throw new Error("no Enter binding ran");
    });
  },
};

/** A paste of whole units at a unit boundary, and its removal: the
 *  structure around the pasted text stays as it was. */
export const paste: Scenario = {
  name: "paste",
  async run(view, doc, plan) {
    await showCaretAt(view, doc.pasteAt);
    const at = doc.pasteAt;
    const length = doc.pasteText.length;
    // The pasted text draws math and diagrams; each paste starts once the
    // last one's have rendered, so what is on screen does not depend on how
    // fast they render.
    const between = async (target: EditorView, step: number) => {
      await (plan.between ?? everyTenthFrame)(target, step);
      await frame();
      await rendered(target);
    };
    return repeat(view, { ...plan, between }, () => {
      view.dispatch({ changes: { from: at, insert: doc.pasteText }, selection: EditorSelection.cursor(at), userEvent: "input.paste" });
      view.dispatch({ changes: { from: at, to: at + length }, userEvent: "delete" });
    });
  },
};

/** Open a fence at line 3 and close it again: everything below changes kind
 *  twice, so this cost grows with the document by nature. */
export const fenceOpenClose: Scenario = {
  name: "fence",
  async run(view, _doc, plan) {
    const at = view.state.doc.line(3).from;
    await showCaretAt(view, at);
    return repeat(view, plan, () => {
      view.dispatch({ changes: { from: at, insert: "```\n" }, userEvent: "input.type" });
      view.dispatch({ changes: { from: at, to: at + 4 }, userEvent: "delete" });
    });
  },
};

export function percentile(values: readonly number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] * 100) / 100;
}
