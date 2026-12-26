// @vitest-environment jsdom
/** The list of actions is whole: nothing in the source edits a note, and no
 *  key is bound, that it does not name. */

/// <reference types="vite/client" />
import { keymap } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { kindOfLine, type LineKind } from "../lineKeys/lineKind";
import { mount, unmount } from "../lineKeys/drive";
import { ACTIONS, NOT_PERFORMED } from "./actions";
import { NOTES } from "./notes";
import { chordOf } from "./perform";

const sources = Object.entries(import.meta.glob<string>("/src/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true })).filter(([path]) => !/\.test\.|[sS]teps\.ts$|\/(?:actions|lineKeys|seen)\/|estHarness|estKeys/.test(path));

const EDIT_NAME = /"((?:input|delete|move|indent)\.[a-z]+(?:[.-][a-z]+)*)"/g;

/** Families of names, asked for and never given to an edit. */
const FAMILIES = new Set(["input.format"]);

describe("the list of actions", () => {
  it("names every edit the source makes", () => {
    const written = new Set(sources.flatMap(([, source]) => [...source.matchAll(EDIT_NAME)].map(([, name]) => name)));
    expect(written.size).toBeGreaterThan(20);
    const claimed = ACTIONS.flatMap(({ events }) => events);
    const isClaimed = (name: string) => FAMILIES.has(name) || name in NOT_PERFORMED || claimed.some((own) => name === own || name.startsWith(`${own}.`));
    expect([...written].filter((name) => !isClaimed(name))).toEqual([]);
  });

  it("names nothing twice", () => {
    const names = ACTIONS.map(({ name }) => name);
    expect(names).toEqual([...new Set(names)]);
    expect(Object.values(NAMED_OTHERWISE).filter((name) => !names.includes(name))).toEqual([]);
  });

  it("is performed on every kind of line", () => {
    const kinds = new Set<string>();
    for (const note of NOTES) {
      const view = mount(`${note}‸`);
      for (let line = 1; line <= view.state.doc.lines; line++) kinds.add(kindOfLine(view.state, line));
      unmount(view);
    }
    const missing = Object.keys(EVERY_KIND).filter((kind) => !kinds.has(kind));
    expect(missing).toEqual([]);
  });

  it("has every key that is bound", () => {
    const view = mount("a‸");
    const bound = view.state.facet(keymap).flat().flatMap(({ mac, key = "", shift }) => [mac ?? key, ...(shift ? [`Shift-${mac ?? key}`] : [])]);
    unmount(view);
    const known = new Set([...ACTIONS.map(({ name }) => name), ...Object.keys(NAMED_OTHERWISE), ...NO_EDIT].map(chordOf));
    expect([...new Set(bound)].filter((name) => name !== "" && !MOVES.test(name) && !known.has(chordOf(name)))).toEqual([]);
  });
});

/** Keys that move the caret or select. */
const MOVES = /(?:Arrow(?:Up|Down|Left|Right)|Home|End|PageUp|PageDown)$|^(?:Shift-)?Ctrl-[abefnplv]$/;
const NO_EDIT = ["Escape", "Mod-a", "Mod-u", "Mod-Shift-u", "Mod-z", "Mod-Shift-z", "Shift-Alt-m", "Shift-Mod-\\", "Mod-Shift-v"];
/** Bound keys, by the name their action has in the list. */
const NAMED_OTHERWISE: Readonly<Record<string, string>> = {
  "Alt-Backspace": "Option-Backspace",
  "Alt-Delete": "Option-Delete",
  "Mod-Backspace": "Cmd-Backspace",
  "Mod-Delete": "Cmd-Delete",
  "Mod-1": "toggleHeading1",
  "Mod-2": "toggleHeading2",
  "Mod-3": "toggleHeading3",
  "Mod-Shift-7": "toggleOrderedList",
  "Mod-Shift-8": "toggleBulletList",
  "Mod-Shift-9": "toggleBlockquote",
  "Mod-b": "toggleBold",
  "Mod-i": "toggleItalic",
  "Mod-e": "toggleInlineCode",
};

/** Every kind of line, held whole by its type. */
const EVERY_KIND: Record<Exclude<LineKind, "none">, true> = {
  empty: true, gap: true, quoteGap: true, tableGap: true, paragraph: true, indented: true, heading: true, rule: true, bullet: true, ordered: true, task: true, nested: true, nestedOrdered: true, nestedTask: true, quotedItem: true, quotedOrdered: true, quotedTask: true, quotedNested: true, quotedNestedOrdered: true, quotedNestedTask: true, continuation: true, quotedContinuation: true, lazy: true, quote: true, emptyQuote: true, quotedGap: true, lazyQuote: true, indentedQuote: true, fence: true, code: true, table: true,
};
