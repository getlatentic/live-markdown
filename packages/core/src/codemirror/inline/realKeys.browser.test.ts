/**
 * @browser: styled text under real keys. On screen it is plain text with a
 * look: at every place the caret stops, a key does to the drawn text what it
 * does to plain text, so no marker shows and no letter goes with one.
 */

import type { EditorView } from "@codemirror/view";
import { userEvent } from "@vitest/browser/context";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { highlightExtension, mathExtension, wikilinkExtension } from "../extensions";
import { MAC, marked, mount, unmount } from "../lineKeys/drive";

const MODULES = [highlightExtension, wikilinkExtension, mathExtension];

const LINES = ["a**bc**d", "a **b*cd*e** f", "`ab`**cd**", "~~ab~~ ==cd==", "a [bc](u) d", "a [[N|bc]] d", "**ab** *cd*", "- a **bc** d", "> a *bc* d", "# a `bc` d"];

const mod = MAC ? "Meta" : "Control";
const chord = (key: string): string => `{${mod}>}${key}{/${mod}}`;

const shown = (text: string): string => text.replace(/[•\u200b\ufeff]/g, "");

const drawn = (view: EditorView): string => shown(view.contentDOM.textContent ?? "");

/** How many drawn letters stand in front of `pos`. The caret stops on both
 *  sides of a style's edge, so arrow presses do not count them. */
function lettersBefore(view: EditorView, pos: number): number {
  const before = document.createRange();
  before.setStart(view.contentDOM, 0);
  const { node, offset } = view.domAtPos(pos);
  before.setEnd(node, offset);
  return shown(before.toString()).length;
}

interface Edit {
  keys: string[];
  /** How many letters are selected first. */
  selects: number;
  /** What it makes of plain text, `from` to `to` selected. */
  plain: (text: string, from: number, to: number) => string;
}

const same = (text: string): string => text;
const cut = (text: string, from: number, to: number): string => text.slice(0, from) + text.slice(to);

const EDITS: Record<string, Edit> = {
  "typing": { keys: ["Z"], selects: 0, plain: (text, at) => `${text.slice(0, at)}Z${text.slice(at)}` },
  "Backspace": { keys: ["{Backspace}"], selects: 0, plain: (text, at) => cut(text, at - 1, at) },
  "Delete": { keys: ["{Delete}"], selects: 0, plain: (text, at) => cut(text, at, at + 1) },
  "Enter": { keys: ["{Enter}"], selects: 0, plain: same },
  "typing over one step": { keys: ["Z"], selects: 1, plain: (text, from, to) => `${text.slice(0, from)}Z${text.slice(to)}` },
  "Backspace over one step": { keys: ["{Backspace}"], selects: 1, plain: cut },
  "bold on one step": { keys: [chord("b")], selects: 1, plain: same },
  "typing over two letters": { keys: ["Z"], selects: 2, plain: (text, from, to) => `${text.slice(0, from)}Z${text.slice(to)}` },
  "Backspace over two letters": { keys: ["{Backspace}"], selects: 2, plain: cut },
  "bold on two letters": { keys: [chord("b")], selects: 2, plain: same },
  "bold, twice": { keys: [chord("b"), chord("b")], selects: 2, plain: same },
  "italic on three letters": { keys: [chord("i")], selects: 3, plain: same },
  "code on two letters": { keys: [chord("e")], selects: 2, plain: same },
};

/** What the editor logs: an exception in one of its plugins goes no further. */
const logged: string[] = [];

beforeEach(() => {
  logged.length = 0;
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void logged.push(args.map((arg) => (arg instanceof Error ? `${arg.message}\n${arg.stack}` : String(arg))).join(" ")));
});

afterEach(() => vi.restoreAllMocks());

/** Typed text reaches the editor through its DOM observer, a moment later. */
async function until(done: () => boolean): Promise<void> {
  for (let waited = 0; !done() && waited < 300; waited += 10) await new Promise((resume) => setTimeout(resume, 10));
}

/** `edit` after `steps` arrow presses from the start of the line's text: what
 *  went wrong, `null` when nothing did, or "past" when the line ends before. */
async function tryAt(line: string, steps: number, name: string, { keys, selects, plain }: Edit): Promise<string | null> {
  const view = mount(`‸${line}`, MODULES);
  try {
    view.focus();
    const text = drawn(view);
    const { length } = view.state.doc;
    await userEvent.keyboard("{Home}");
    for (let step = 0; step < steps; step++) {
      if (view.state.selection.main.head === length) return "past";
      await userEvent.keyboard("{ArrowRight}");
    }
    for (let step = 0; step < selects; step++) await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
    const { from, to } = view.state.selection.main;
    const place = marked(view);
    const [start, end] = [lettersBefore(view, from), lettersBefore(view, to)];
    // In front of the text Backspace takes the line's marker.
    if (name === "Backspace" && start === 0) return null;
    // Nothing is left to select at the end of the line.
    if (selects > 0 && from === to) return null;
    const expected = plain(text, start, end);
    for (const key of keys) await userEvent.keyboard(key);
    // Enter breaks the line at its spaces, and may drop them there.
    const seen = (shows: string): string => (name === "Enter" ? shows.replace(/ /g, "") : shows);
    const isRight = (): boolean => seen(drawn(view)) === seen(expected);
    await until(isRight);
    if (logged.length > 0) return `${place} logs ${logged.splice(0).join("; ")}`;
    return isRight() ? null : `${place} draws ${JSON.stringify(drawn(view))}, not ${JSON.stringify(expected)}: ${JSON.stringify(marked(view))}`;
  } finally {
    unmount(view);
  }
}

describe.each(Object.entries(EDITS))("%s", (name, edit) => {
  it("does to styled text what it does to plain text", async () => {
    const wrong: string[] = [];
    let all = 0;
    for (const line of LINES) {
      for (let steps = 0; ; steps++) {
        const problem = await tryAt(line, steps, name, edit);
        if (problem === "past") break;
        all += 1;
        if (problem) wrong.push(problem);
      }
    }
    expect(wrong.join("\n")).toBe("");
    expect(all).toBeGreaterThan(40);
  }, 300_000);
});

it("code beside a formula and a wikilink's name leaves their spaces plain, and comes off", async () => {
  const line = "«A [[N|name]] and $x$ here»";
  const view = mount(line, MODULES);
  try {
    view.focus();
    await userEvent.keyboard(chord("e"));
    expect(view.state.doc.toString()).toBe("`A` [[N|`name`]] `and` $x$ `here`");
    await userEvent.keyboard(chord("e"));
    expect(marked(view)).toBe(line);
  } finally {
    unmount(view);
  }
});
