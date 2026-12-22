// The mapper agrees with ChangeDesc.mapPos on random change sets, for every
// position, side and mode.
import { ChangeSet, type ChangeSpec, MapMode } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { ChangeMapper } from "./changeMapper";

/** A small seeded generator, so a failure repeats. */
function random(seed: number): () => number {
  return () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
}

function randomChanges(next: () => number, length: number): ChangeSet {
  const specs: ChangeSpec[] = [];
  for (let at = 0; at <= length; at += 1 + Math.floor(next() * 4)) {
    if (next() < 0.5) continue;
    const to = Math.min(length, at + Math.floor(next() * 3));
    specs.push({ from: at, to, insert: "x".repeat(Math.floor(next() * 3)) });
    at = to;
  }
  return ChangeSet.of(specs, length);
}

describe("ChangeMapper", () => {
  it("maps as ChangeDesc.mapPos does", () => {
    const next = random(7);
    const modes = [MapMode.Simple, MapMode.TrackDel, MapMode.TrackBefore, MapMode.TrackAfter];
    for (let round = 0; round < 300; round++) {
      const length = Math.floor(next() * 30);
      const changes = randomChanges(next, length);
      const descs = [changes.desc, changes.invertedDesc];
      for (const desc of descs) {
        const mapper = new ChangeMapper(desc);
        for (let pos = 0; pos <= desc.length; pos++) {
          for (const assoc of [-1, 1]) {
            for (const mode of modes) expect(mapper.mapPos(pos, assoc, mode), `${round} ${pos} ${assoc} ${mode}`).toBe(desc.mapPos(pos, assoc, mode));
          }
        }
      }
    }
  });
});
