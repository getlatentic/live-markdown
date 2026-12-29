/** @browser: two whole editors changing one note at random at the same time.
 *  Whatever they do, they end with one text, drawn the same in both. */

import { EditorSelection } from "@codemirror/state";
import fc from "fast-check";
import { afterEach, expect, it, vi } from "vitest";

import { commitHeldInput } from "../codemirror/core/heldInput";
import { blockCommands, formatCommands } from "../codemirror/format";
import { createMarkdownEditor, type MarkdownEditor } from "../createMarkdownEditor";
import { NoteForTests } from "./noteForTests";
import { SharedDocument } from "./sharedDocument";

const NOTE = "# Ìwé\n\nA **bold** line with [[link]] and `code`.\n\n| Name | Role |\n| - | - |\n| Ada | author |\n| Bọ́lá | **editor** |\n\n1. one\n2. two\n   - deep\n\n> quoted\n\n```js\nlet a = 1;\n```\n\nLast line. 😀\n";
const SEED = Number(import.meta.env.SHARED_TEXT_SEED ?? 1);
const RUNS = Number(import.meta.env.SHARED_TEXT_RUNS ?? 25);

const COMMANDS = [...Object.values(formatCommands), ...Object.values(blockCommands)].filter((command) => command.length === 1) as ((view: MarkdownEditor["view"]) => unknown)[];

const step = fc.oneof(
  { weight: 4, arbitrary: fc.record({ do: fc.constant("type" as const), who: fc.nat(1), at: fc.nat(), cut: fc.nat(6), text: fc.constantFrom("x", "ọ̀", "\n", "| ", "**", "```\n", "- ", "") }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant("command" as const), who: fc.nat(1), at: fc.nat(), cut: fc.nat(12), which: fc.nat() }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant("cell" as const), who: fc.nat(1), at: fc.nat() }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant("mode" as const), who: fc.nat(1) }) },
  { weight: 6, arbitrary: fc.record({ do: fc.constant("deliver" as const), which: fc.nat() }) },
);

let close = (): void => {};
afterEach(() => close());

function open(note: NoteForTests, errors: unknown[]) {
  const windows = [0, 1].map(() => {
    const parent = document.body.appendChild(document.createElement("div"));
    const doc = new SharedDocument(note.attach(), { onError: (error) => errors.push(error) });
    return { parent, doc, editor: createMarkdownEditor(parent, { value: "", shared: doc, filePath: "a.md", onChange: () => {} }) };
  });
  close = () => {
    for (const { parent, doc, editor } of windows) {
      editor.destroy();
      doc.close();
      parent.remove();
    }
    close = () => {};
  };
  return windows;
}

/** Types in a cell of a table, and leaves the cell open. */
function typeInCell({ editor }: { editor: MarkdownEditor }, at: number): void {
  const cells = [...editor.view.dom.querySelectorAll<HTMLElement>("[data-row][data-col]")];
  const cell = cells[at % (cells.length || 1)];
  if (!cell) return;
  const { right, top, height } = cell.getBoundingClientRect();
  const mouse = { bubbles: true, cancelable: true, button: 0, clientX: right - 1, clientY: top + height / 2 };
  cell.dispatchEvent(new MouseEvent("mousedown", mouse));
  cell.dispatchEvent(new MouseEvent("mouseup", mouse));
  document.execCommand("insertText", false, "ẹ");
}

/** The text of every cell. An editor draws only what is near the screen, so
 *  the whole note is brought there first. */
async function cellsDrawn({ parent, editor: { view } }: { parent: HTMLElement; editor: MarkdownEditor }): Promise<(string | null)[]> {
  parent.scrollIntoView({ block: "start" });
  await vi.waitFor(() => {
    view.requestMeasure();
    expect(view.viewport).toEqual({ from: 0, to: view.state.doc.length });
  });
  return [...view.dom.querySelectorAll("[data-row][data-col]")].map((cell) => cell.textContent);
}

it("ends with one text, drawn the same in both", { timeout: 120_000 }, async () => {
  const logged = vi.spyOn(console, "error");
  await fc.assert(
    fc.asyncProperty(fc.array(step, { minLength: 10, maxLength: 40, size: "max" }), async (steps) => {
      const note = new NoteForTests(NOTE);
      const errors: unknown[] = [];
      const windows = open(note, errors);
      const modes = ["wysiwyg", "wysiwyg"];
      for (const act of steps) {
        if (act.do === "deliver") {
          note.waiting.splice(act.which % (note.waiting.length || 1), 1)[0]?.();
        } else if (act.do === "cell") {
          typeInCell(windows[act.who], act.at);
        } else if (act.do === "mode") {
          modes[act.who] = modes[act.who] === "source" ? "wysiwyg" : "source";
          windows[act.who].editor.setMode(modes[act.who] as "source");
        } else {
          const { view } = windows[act.who].editor;
          const from = act.at % (view.state.doc.length + 1);
          const range = EditorSelection.range(from, Math.min(view.state.doc.length, from + act.cut));
          view.dispatch({ selection: range });
          if (act.do === "command") COMMANDS[act.which % COMMANDS.length](view);
          else view.dispatch(view.state.replaceSelection(act.text), { userEvent: "input.type" });
        }
        await new Promise((resume) => (act.do === "deliver" ? setTimeout(resume) : resume(null)));
      }
      for (const { editor } of windows) {
        editor.setMode("wysiwyg");
        // An open cell shows what is typed, spaces and all.
        commitHeldInput(editor.view);
      }
      await note.deliverAll();
      await new Promise((resume) => setTimeout(resume, 50));
      const text = note.body.toString();
      expect(errors).toEqual([]);
      expect(logged.mock.calls).toEqual([]);
      expect(windows.map(({ editor }) => editor.view.state.doc.toString())).toEqual([text, text]);
      const a = await cellsDrawn(windows[0]);
      expect(await cellsDrawn(windows[1])).toEqual(a);
      close();
    }),
    { numRuns: RUNS, seed: SEED, endOnFailure: true },
  );
});
