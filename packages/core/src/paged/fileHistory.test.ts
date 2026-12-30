import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { type Change, FileHistory, type Step } from "./fileHistory";
import { utf8Length } from "./utf8";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** The text with the bytes `[from, to)` replaced, and the change that takes
 *  that back. */
function replaced(text: string, from: number, to: number, by: string): { text: string; back: Change } {
  const bytes = encoder.encode(text);
  const part = (start: number, end?: number): string => decoder.decode(bytes.subarray(start, end));
  return { text: part(0, from) + by + part(to), back: { from, to: from + utf8Length(by), before: part(from, to) } };
}

const nowhere = (): Step["selection"] => ({ anchor: 0, head: 0 });

/** Takes the next step of `way` on `text`, as the view does. */
function taken(history: FileHistory, way: "undo" | "redo", text: string): string {
  const step = history.next(way)!;
  const backs: Change[] = [];
  let now = text;
  for (const { from, to, before } of [...step.changes].reverse()) {
    const made = replaced(now, from, to, before);
    now = made.text;
    backs.unshift(made.back);
  }
  // Each is placed in the text that all of them leave.
  let moved = 0;
  const changes = backs.map((back) => {
    const placed = { ...back, from: back.from + moved, to: back.to + moved };
    moved += utf8Length(back.before) * -1 + (back.to - back.from);
    return placed;
  });
  history.taken(way, { changes, selection: { anchor: 0, head: 0 } });
  return now;
}

/** Where the characters of `text` start, in bytes, and its end. */
const places = (text: string): number[] => [...text].reduce((all, char) => [...all, all[all.length - 1] + utf8Length(char)], [0]);

describe("the edits to a file that can be taken back", () => {
  it("are taken back to the text there was, and made again, whatever was typed", () => {
    const edit = fc.record({ at: fc.nat(), length: fc.nat(3), text: fc.constantFrom("", "a", "é", "😀b", "two words"), event: fc.constantFrom("input.type", "delete.backward", "input.paste"), wait: fc.constantFrom(10, 900) });
    fc.assert(
      fc.property(fc.array(edit, { maxLength: 25 }), (edits) => {
        const history = new FileHistory();
        const start = "Héllo 😀 there";
        let text = start;
        let time = 0;
        for (const { at, length, text: by, event, wait } of edits) {
          const all = places(text);
          const first = at % all.length;
          const made = replaced(text, all[first], all[Math.min(all.length - 1, first + length)], by);
          text = made.text;
          time += wait;
          history.made([made.back], nowhere, time, event);
        }
        let now = text;
        while (history.next("undo")) now = taken(history, "undo", now);
        expect(now).toBe(start);
        while (history.next("redo")) now = taken(history, "redo", now);
        expect(now).toBe(text);
      }),
      { numRuns: 500 },
    );
  });

  it("are one step while typing goes on in one place", () => {
    const history = new FileHistory();
    for (let key = 0; key < 5; key++) history.made([{ from: 10 + key, to: 11 + key, before: "" }], nowhere, key * 100, "input.type");
    expect(history.next("undo")!.changes).toEqual([{ from: 10, to: 15, before: "" }]);
    history.made([{ from: 15, to: 16, before: "" }], nowhere, 5000, "input.type");
    expect(history.next("undo")!.changes).toEqual([{ from: 15, to: 16, before: "" }]);
  });

  it("keep no more than so much text, the last steps first", () => {
    const history = new FileHistory();
    const large = "x".repeat(1024 * 1024);
    for (let n = 0; n < 10; n++) history.made([{ from: n, to: n, before: large }], nowhere, n * 1000);
    const kept: number[] = [];
    for (let step = history.next("undo"); step; step = history.next("undo")) {
      kept.push(step.changes[0].from);
      history.taken("undo", null);
    }
    expect(kept).toEqual([9, 8, 7, 6]);
  });
});
