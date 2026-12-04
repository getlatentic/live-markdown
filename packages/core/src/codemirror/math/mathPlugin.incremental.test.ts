/**
 * The math kept up to date edit by edit is the math a fresh read of the
 * document gives, after any run of edits.
 */
import type { DecorationSet } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { fuzzCases, parsed, parsedState, randomEdit, SAMPLE, SAMPLES, seeded } from "../core/randomEdits";
import { computeDecorations, mathPlugin } from "./mathPlugin";
import type { MathWidget } from "./mathWidget";
import { countLineReads } from "../core/lineReads";

function listed(set: DecorationSet): string[] {
  const rows: string[] = [];
  set.between(0, Number.MAX_SAFE_INTEGER, (from, to, decoration) => {
    const widget = decoration.spec.widget as MathWidget;
    rows.push(`${from}-${to} ${JSON.stringify(widget)}`);
  });
  return rows;
}

describe("math kept up to date by the lines an edit touches", () => {
  it.each(fuzzCases(16))("matches a fresh read after every one of 400 random edits (%s, seed %i)", (sample, seed) => {
    const random = seeded(seed);
    let state = parsedState(SAMPLES[sample], [mathPlugin]);
    for (let step = 0; step < 400; step++) {
      const spec = randomEdit(state, random);
      state = parsed(state.update(spec).state);
      const fresh = computeDecorations(state);
      const kept = state.field(mathPlugin);
      const where = `${sample}, seed ${seed}, step ${step}: ${JSON.stringify(spec.changes)}\n${state.doc.toString()}`;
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

  it("matches a fresh read in a paragraph whose code spans and math cross its lines", () => {
    const paragraph = Array.from({ length: 40 }, (_, i) => (i % 7 === 3 ? `line ${i} opens \`code $a$` : i % 7 === 5 ? `closes it\` then $b_${i}$ math` : `line ${i} with $x_${i}$ and \`$no$\``)).join("\n");
    for (let seed = 1; seed <= 16; seed++) {
      const random = seeded(seed);
      let state = parsedState(`${paragraph}\n`, [mathPlugin]);
      for (let step = 0; step < 200; step++) {
        const spec = randomEdit(state, random);
        state = parsed(state.update(spec).state);
        expect(listed(state.field(mathPlugin).decorations), `seed ${seed}, step ${step}: ${JSON.stringify(spec.changes)}`).toEqual(listed(computeDecorations(state).decorations));
      }
    }
  });

  it("reads as many lines for a key in a long paragraph whatever its length", () => {
    const linesRead = (lines: number): number => {
      const doc = Array.from({ length: lines }, (_, i) => `line ${i} of one paragraph, with *some* emphasis`).join("\n");
      const state = parsedState(doc, [mathPlugin]);
      const tr = state.update({ changes: { from: Math.floor(doc.length / 2), insert: "x" } });
      parsed(tr.startState);
      return countLineReads(() => tr.state.field(mathPlugin));
    };
    expect(linesRead(20_000)).toBe(linesRead(2_000));
  });

  it("matches a fresh read when whole blocks are pasted among blocks, or a lone $$ is left open", () => {
    const blocks = Array.from({ length: 12 }, (_, i) => `Text ${i} with $a_${i}$.\n\n$$\nx_${i}\n$$\n`).join("\n");
    const pieces = ["$$\nnew\n$$\n", "\n$$\ny\n$$\n\n", "$$\n", "\n$$", "`$$`\n", "```\n$$\n```\n"];
    for (let seed = 1; seed <= 16; seed++) {
      const random = seeded(seed);
      let state = parsedState(blocks, [mathPlugin]);
      for (let step = 0; step < 200; step++) {
        const from = state.doc.line(1 + Math.floor(random() * state.doc.lines)).from;
        const spec = random() < 0.5 ? { changes: { from, insert: pieces[Math.floor(random() * pieces.length)] } } : randomEdit(state, random);
        state = parsed(state.update(spec).state);
        const where = `seed ${seed}, step ${step}: ${JSON.stringify(spec.changes)}`;
        const fresh = computeDecorations(state);
        expect(listed(state.field(mathPlugin).decorations), where).toEqual(listed(fresh.decorations));
        expect(state.field(mathPlugin).unclosed, where).toBe(fresh.unclosed);
      }
    }
  });

  it("pairs a lone $$ left open above with the first of a block pasted below it", () => {
    const doc = "Intro\n\n$$\nopened, never closed\n\nText\n\nMore\n";
    const at = doc.indexOf("More");
    const state = parsed(parsedState(doc, [mathPlugin]).update({ changes: { from: at, insert: "$$\nz\n$$\n" } }).state);
    expect(listed(state.field(mathPlugin).decorations)).toEqual(listed(computeDecorations(state).decorations));
  });

  it("reads as many lines to paste whole blocks among blocks whatever the note's length", () => {
    const linesRead = (units: number): number => {
      const doc = Array.from({ length: units }, (_, i) => `Text ${i} with $a_${i}$.\n\n$$\nx_${i}\n$$\n`).join("\n");
      const state = parsedState(doc, [mathPlugin]);
      const at = state.doc.line(Math.floor(state.doc.lines / 2)).from;
      const tr = state.update({ changes: { from: at, insert: "\n$$\npasted\n$$\n\nand $b$ after\n" } });
      parsed(tr.startState);
      return countLineReads(() => tr.state.field(mathPlugin));
    };
    expect(linesRead(4_000)).toBe(linesRead(400));
  });
});
