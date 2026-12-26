// @vitest-environment jsdom
/** Blocks pasted over whole blocks read as they do in a note of their own,
 *  and every line outside the selection reads as it did. Each block stands
 *  above, under and in the selection, with an empty line between or none. */
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { editorDialect } from "../editorDialect";
import { mount, marked, paste, unmount } from "../lineKeys/drive";
import { readSpan } from "./read";

const extensions = markdown({ base: markdownLanguage, extensions: [...editorDialect] });

const BLOCKS = {
  text: "ta\ntb",
  heading: "# ha",
  bullets: "- ba\n- bb",
  numbers: "1. na\n2. nb",
  quote: "> qa\n> qb",
  code: "```\nca\n```",
  table: "| a |\n| - |\n| 1 |",
};
const PASTES = { ...BLOCKS, "text and a list": "pa\n\n- pb\n  - pc", "a list from its middle": "3. pa\n4. pb", "a list and text": "- pa\n\npb", html: "<div>\npa\n</div>" };
type Block = keyof typeof BLOCKS;
const names = Object.keys(BLOCKS) as Block[];

/** How each line with text reads: whether it goes on from the line above, its
 *  quotes and items, its block, its text. */
function reading(doc: string): string[] {
  const state = EditorState.create({ doc, extensions });
  const lines = readSpan(state, 1, state.doc.lines).lines;
  return lines.filter((line) => line.leaf !== "blank").map((line) => `${line.continuesParagraph ? "" : "+"}${line.containers.map(({ kind }) => kind).join(">")} ${line.leaf} ${line.text.trim()}`);
}

/** Whether two blocks of the kind, `gap` apart, are one: the selection is then
 *  part of a block. */
const goesOn = (kind: Block, gap: string): boolean => kind === "bullets" || kind === "numbers" || (kind === "table" && gap === "\n");

describe("blocks pasted over whole blocks", () => {
  it.each(names)("replace them between any two blocks: over %s", (selected) => {
    const wrong: unknown[] = [];
    let all = 0;
    for (const above of ["", ...names] as const)
      for (const below of ["", ...names] as const)
        for (const gap of ["\n", "\n\n"])
          for (const [name, text] of Object.entries(PASTES)) {
            const [head, tail] = [above && BLOCKS[above] + gap, below && gap + BLOCKS[below]];
            const [headRead, ownRead, tailRead] = [above ? BLOCKS[above] : "", BLOCKS[selected], below ? BLOCKS[below] : ""].map(reading);
            // Without an empty line some blocks run into each other: the selection is part of one.
            if (reading(head + BLOCKS[selected] + tail).join("\n") !== [...headRead, ...ownRead, ...tailRead].join("\n")) continue;
            if (goesOn(selected, gap) && (above === selected || below === selected)) continue;
            // Text pasted over a heading is the heading's.
            if (selected === "heading" && name.startsWith("text")) continue;
            all += 1;
            const view = mount(`${head}«${BLOCKS[selected]}»${tail}`);
            paste(view, { text });
            const after = marked(view).replace(/[‸«»]/g, "");
            unmount(view);
            const [is, was] = [reading(after), [...headRead, ...reading(text), ...tailRead]];
            if (is.join("\n") !== was.join("\n")) wrong.push(JSON.stringify({ above, below, gap, name, after }));
          }
    expect(all).toBeGreaterThan(300);
    expect({ count: wrong.length, first: wrong.slice(0, 12) }).toEqual({ count: 0, first: [] });
  }, 60_000);
});
