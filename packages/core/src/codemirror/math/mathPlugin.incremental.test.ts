/**
 * The math kept up to date edit by edit is the math a fresh read of the
 * document gives, after any run of edits.
 */
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import type { DecorationSet } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";

import { parsed, parsedState, randomEdit, SAMPLE, seeded } from "../core/randomEdits";
import { editorDialect } from "../editorDialect";
import { computeDecorations, mathPlugin } from "./mathPlugin";
import type { MathWidget } from "./mathWidget";

function listed(set: DecorationSet): string[] {
  const rows: string[] = [];
  set.between(0, Number.MAX_SAFE_INTEGER, (from, to, decoration) => {
    const widget = decoration.spec.widget as MathWidget;
    rows.push(`${from}-${to} ${JSON.stringify(widget)}`);
  });
  return rows;
}

describe("math kept up to date by the lines an edit touches", () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])("matches a fresh read after every one of 400 random edits (seed %i)", (seed) => {
    const random = seeded(seed);
    let state = parsedState(SAMPLE, [mathPlugin]);
    for (let step = 0; step < 400; step++) {
      const spec = randomEdit(state, random);
      state = parsed(state.update(spec).state);
      const fresh = computeDecorations(state);
      const kept = state.field(mathPlugin);
      const where = `seed ${seed}, step ${step}: ${JSON.stringify(spec.changes)}\n${state.doc.toString()}`;
      expect(listed(kept.decorations), where).toEqual(listed(fresh.decorations));
      expect(listed(kept.atomic), where).toEqual(listed(fresh.atomic));
    }
  });

  it("keeps the math an edit is not near, and reads no line of it again", () => {
    const state = parsedState(SAMPLE, [mathPlugin]);
    const first = (set: DecorationSet): unknown => {
      let found: unknown = null;
      set.between(0, 60, (_from, _to, decoration) => void (found ??= decoration));
      return found;
    };
    const after = parsed(state.update({ changes: { from: state.doc.length, insert: "x" } }).state);
    expect(first(after.field(mathPlugin).decorations)).toBe(first(state.field(mathPlugin).decorations));
  });

  it("reads again the lines the parser reaches after the math was read", () => {
    const doc = `${"text with $a$\n\n".repeat(50_000)}\`\`\`\n$x$\n\`\`\`\n`;
    const start = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [...editorDialect] }), mathPlugin] });
    expect(syntaxTree(start).length).toBeLessThan(doc.length);
    const state = parsed(start);
    expect(listed(state.field(mathPlugin).decorations)).toEqual(listed(computeDecorations(state).decorations));
  });

  it("reads again the lines an edit leaves past a shorter parse", () => {
    const doc = `${"para $a$\n\n\`\`\`\n$x$\n\`\`\`\n\n".repeat(20_000)}`;
    const state = parsedState(doc, [mathPlugin]);
    const edited = state.update({ changes: { from: 0, insert: "\`\`\`\n" } }).state;
    expect(syntaxTree(edited).length).toBeLessThan(edited.doc.length);
    const settled = parsed(edited);
    expect(listed(settled.field(mathPlugin).decorations)).toEqual(listed(computeDecorations(settled).decorations));
  });

  it("keeps the math above when the parse reaches a block of math", () => {
    const doc = `intro $q$\n\n${"text with $a$\n\n$$\nx\n$$\n\n".repeat(30_000)}`;
    const start = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [...editorDialect] }), mathPlugin] });
    expect(syntaxTree(start).length).toBeLessThan(doc.length);
    const first = (set: DecorationSet): unknown => {
      let found: unknown = null;
      set.between(0, 12, (_from, _to, decoration) => void (found ??= decoration));
      return found;
    };
    const state = parsed(start);
    expect(first(state.field(mathPlugin).decorations)).toBe(first(start.field(mathPlugin).decorations));
    expect(listed(state.field(mathPlugin).decorations)).toEqual(listed(computeDecorations(state).decorations));
  });

  it("reads only the new lines as the parse reaches `$$` in code, step by step", () => {
    const doc = `intro $q$\n\n${"text with $a$\n\n\`\`\`\n$$\n\`\`\`\n\n".repeat(20_000)}`;
    let state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [...editorDialect] }), mathPlugin] });
    expect(syntaxTree(state).length).toBeLessThan(doc.length);
    const first = (set: DecorationSet): unknown => {
      let found: unknown = null;
      set.between(0, 12, (_from, _to, decoration) => void (found ??= decoration));
      return found;
    };
    const mark = first(state.field(mathPlugin).decorations);
    for (let upto = syntaxTree(state).length + 20_000; upto < doc.length + 20_000; upto += 20_000) {
      ensureSyntaxTree(state, Math.min(upto, doc.length), 5000);
      state = state.update({}).state;
      expect(first(state.field(mathPlugin).decorations)).toBe(mark);
    }
    expect(listed(state.field(mathPlugin).decorations)).toEqual(listed(computeDecorations(state).decorations));
  });

  it.each(Array.from({ length: 20 }, (_, block) => block))("matches a full read once the parse finishes, after parses cut short (seeds block %i)", (block) => {
    const pieces = ["```\n$x$\n```\n", "$$\n$a$\n$$\n", "~~~\n", "    $i$ indented\n", "text `$c$` and $m$\n", "<div>\n$h$\n</div>\n"];
    let clock = 0;
    let tick = 0;
    // Each read of the clock costs `tick` ms, so a parse stops after a few steps.
    const now = vi.spyOn(Date, "now").mockImplementation(() => (clock += tick));
    try {
      for (let seed = block * 20; seed < block * 20 + 20; seed++) {
        const random = seeded(seed * 104729 + 1);
        let doc = "";
        for (let piece = 2 + Math.floor(random() * 40); piece > 0; piece--) {
          doc += random() < 0.5 ? SAMPLE : pieces[Math.floor(random() * pieces.length)].repeat(1 + Math.floor(random() * 30));
        }
        tick = 0;
        let state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [...editorDialect] }), mathPlugin] });
        for (let step = 0; step < 150; step++) {
          tick = [0, 0, 1, 2, 5][Math.floor(random() * 5)];
          if (random() < 0.6) {
            const spec = random() < 0.2 ? { changes: { from: Math.floor(random() * state.doc.length), insert: pieces[Math.floor(random() * pieces.length)] } } : randomEdit(state, random);
            state = state.update(spec).state;
          } else {
            tick = 0;
            ensureSyntaxTree(state, Math.floor(random() * (state.doc.length + 1)), 1e9);
            state = state.update({}).state;
          }
        }
        tick = 0;
        state = parsed(state);
        expect(listed(state.field(mathPlugin).decorations), `seed ${seed}`).toEqual(listed(computeDecorations(state).decorations));
      }
    } finally {
      now.mockRestore();
    }
  });
});
