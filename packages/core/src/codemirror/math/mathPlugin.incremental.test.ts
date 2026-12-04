/**
 * The math kept up to date edit by edit is the math a fresh read of the
 * document gives, after any run of edits.
 */
import { Text } from "@codemirror/state";
import type { DecorationSet } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { fuzzCases, parsed, parsedState, randomEdit, SAMPLE, SAMPLES, seeded } from "../core/randomEdits";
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
});

/** Lines looked up by number or position while `run` runs. */
function countLineReads(run: () => void): number {
  const proto = Text.prototype as unknown as Record<"line" | "lineAt", (this: Text, at: number) => unknown>;
  const original = { line: proto.line, lineAt: proto.lineAt };
  let reads = 0;
  for (const name of ["line", "lineAt"] as const) {
    proto[name] = function (at) {
      reads++;
      return original[name].call(this, at);
    };
  }
  try {
    run();
  } finally {
    Object.assign(proto, original);
  }
  return reads;
}
