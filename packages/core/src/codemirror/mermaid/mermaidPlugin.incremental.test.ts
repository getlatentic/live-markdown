/**
 * The diagram fences and the diagrams drawn for them, kept up to date edit by
 * edit, are what a fresh read of the document gives, after any run of edits
 * and selections; and an edit or a caret move does as much work whatever the
 * number of diagrams.
 */
import { EditorSelection, EditorState, type SelectionRange } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { withParseBudget } from "../core/parseBudget";
import { fuzzCases, parsed, parsedState, randomEdit, SAMPLES, seeded } from "../core/randomEdits";
import { measureReads, readsAsMuch } from "../core/workCounters";
import { mermaidField } from "./mermaidPlugin";
import { type MermaidWidget } from "./mermaidWidget";

function listed(state: EditorState): string[] {
  const rows: string[] = [];
  for (const cursor = state.field(mermaidField).blocks.iter(); cursor.value; cursor.next()) rows.push(`${cursor.from}-${cursor.to} ${JSON.stringify(cursor.value.source)}`);
  return rows;
}

describe("diagram fences kept up to date by the blocks around each edit", () => {
  it.each(fuzzCases(16))("match a fresh read after every one of 400 random edits (%s, seed %i)", (sample, seed) => {
    const random = seeded(seed);
    let state = parsedState(SAMPLES[sample], [mermaidField]);
    for (let step = 0; step < 400; step++) {
      const spec = randomEdit(state, random);
      state = parsed(state.update({ ...spec, selection: EditorSelection.cursor(0) }).state).update({}).state;
      const fresh = parsedState(state.doc.toString(), [mermaidField]);
      expect(listed(state), `${sample}, seed ${seed}, step ${step}: ${JSON.stringify(spec.changes)}\n${state.doc.toString()}`).toEqual(listed(fresh));
    }
  });
});

/** The diagrams drawn: where, from what source, and whether selected. */
function drawn(state: EditorState): string[] {
  const rows: string[] = [];
  for (const cursor = state.field(mermaidField).decorations.iter(); cursor.value; cursor.next()) {
    const widget = cursor.value.spec.widget as MermaidWidget;
    rows.push(`${cursor.from}-${cursor.to} ${JSON.stringify(widget.source)}${widget.selected ? " selected" : ""}`);
  }
  return rows;
}

/** What should be drawn for the fences `state` holds now, parsed or not: a
 *  diagram for each, but for one a selection endpoint sits inside of, behind the marks of its line, selected
 *  when a selection covers it. */
function drawnForFences(state: EditorState): string[] {
  const rows: string[] = [];
  const ranges = state.selection.ranges;
  for (const cursor = state.field(mermaidField).blocks.iter(); cursor.value; cursor.next()) {
    const { from, to } = cursor;
    const textFrom = from + /^[\s>]*/.exec(state.doc.lineAt(from).text)![0].length;
    if (ranges.some((range) => [range.anchor, range.head].some((pos) => pos > textFrom && pos < to))) continue;
    const selected = ranges.some((range) => !range.empty && range.from <= from && range.to >= to);
    rows.push(`${from}-${to} ${JSON.stringify(cursor.value.source)}${selected ? " selected" : ""}`);
  }
  return rows;
}

/** A caret, or a range, anywhere in `state`'s document. */
/** A caret, a range, or two ranges: a selection can gain or lose a range. */
function randomSelection(state: EditorState, random: () => number): EditorSelection {
  const at = () => Math.floor(random() * (state.doc.length + 1));
  const pick = random();
  if (pick < 0.4) return EditorSelection.single(at());
  if (pick < 0.8) return EditorSelection.single(at(), at());
  return EditorSelection.create([EditorSelection.range(at(), at()), EditorSelection.range(at(), at())]);
}

describe("the diagrams drawn, kept up to date edit by edit", () => {
  it("stay as they were after a transaction that changes neither the text, the tree nor the selection", () => {
    // CodeMirror takes the same value back as no change, and computes
    // nothing again from the field.
    const state = parsedState(SAMPLES.SAMPLE, [mermaidField]);
    expect(state.update({}).state.field(mermaidField)).toBe(state.field(mermaidField));
  });

  /** The samples, and one longer than a parse chunk reaches, so that under
   *  the cut budget an edit can land past the end of the tree. */
  const docs: Record<string, string> = {
    ...SAMPLES,
    LONG: Array.from({ length: 150 }, (_, i) => `Paragraph ${i} with *emphasis*.\n\n\`\`\`mermaid\ngraph TD\n  a${i} --> b\n\`\`\``).join("\n\n") + `\n\n${SAMPLES.SAMPLE}`,
  };
  const cases = (["never runs out", "one chunk per transaction"] as const).flatMap((budget) =>
    Object.keys(docs).flatMap((name) => Array.from({ length: 8 }, (_, i) => [budget, name, i + 1] as const)),
  );

  it.each(cases)("match a fresh draw after every one of 400 random edits and selections (%s, %s, seed %i)", (budget, name, seed) => {
    const random = seeded(seed);
    const extensions = [mermaidField, EditorState.allowMultipleSelections.of(true)];
    let state = parsedState(docs[name], extensions);
    for (let step = 0; step < 400; step++) {
      // Edits and selections land on a tree that may stop short of them;
      // what is drawn is compared once the parse has caught up.
      const spec = random() < 0.6 ? randomEdit(state, random) : {};
      state = withParseBudget(budget, () => {
        const edited = state.update(spec).state;
        return edited.update({ selection: randomSelection(edited, random) }).state;
      });
      const where = `${budget}, ${name}, seed ${seed}, step ${step}: ${JSON.stringify(spec)} ${JSON.stringify(state.selection.toJSON())}\n${state.doc.toString()}`;
      expect(drawn(state), where).toEqual(drawnForFences(state));
      if (random() < 0.5) continue;
      state = parsed(state).update({}).state;
      const fresh = parsedState(state.doc.toString(), extensions).update({ selection: state.selection }).state;
      expect(drawn(state), where).toEqual(drawn(fresh));
    }
  });
});

describe("a key or a caret move among many diagrams", () => {
  const pad = (i: number) => String(i).padStart(6, "0");
  const diagram = (i: number) => `\`\`\`mermaid\ngraph TD\n  a${pad(i)} --> b${pad(i)}\n\`\`\``;
  const doc = (count: number) => Array.from({ length: count }, (_, i) => `Paragraph ${pad(i)} before a diagram.\n\n${diagram(i)}`).join("\n\n") + "\n";

  type Run = (state: EditorState, at: number) => EditorState;

  /** What `run` reads in a note of `count` diagrams, with the selection
   *  `selected` gives for the middle paragraph: by default, the caret. */
  const readsWith = (count: number, run: Run, selected: (at: number) => EditorSelection | SelectionRange = (at) => EditorSelection.cursor(at)) => {
    const state = parsedState(doc(count), [EditorState.allowMultipleSelections.of(true), mermaidField]);
    const at = state.doc.toString().indexOf(`Paragraph ${pad(count >> 1)} `) + 3;
    const ready = parsed(state.update({ selection: selected(at) }).state);
    ready.field(mermaidField);
    return measureReads(() => run(ready, at).field(mermaidField));
  };

  const typing = (state: EditorState, at: number) => {
    let next = state;
    for (const [i, key] of [..."xyz"].entries()) next = parsed(next.update({ changes: { from: at + i, insert: key }, selection: EditorSelection.cursor(at + i + 1) }).state);
    return next;
  };

  /** Into the diagram below the caret, which shows its source, and out. */
  const caretMoves = (state: EditorState, at: number) => {
    const inside = at + state.sliceDoc(at, at + 200).indexOf("graph TD") + 2;
    let next = state;
    for (const to of [at + 1, inside, at]) next = next.update({ selection: EditorSelection.cursor(to) }).state;
    return next;
  };

  /** From the top of the note to the middle paragraph. */
  const fromTop = (at: number) => EditorSelection.range(0, at);

  /** A selection from the top grown by a character, then by the diagram
   *  below, as Shift and an arrow or a drag would. */
  const extending = (state: EditorState, at: number) => {
    const below = at + state.sliceDoc(at, at + 200).indexOf("```\n\n") + 4;
    let next = state;
    for (const to of [at + 1, below]) next = next.update({ selection: EditorSelection.range(0, to) }).state;
    return next;
  };

  /** To the top of the note and back, as a click or Cmd-Home would. */
  const caretJumps = (state: EditorState, at: number) => {
    let next = state;
    for (const to of [0, at]) next = next.update({ selection: EditorSelection.cursor(to) }).state;
    return next;
  };

  /** The first three characters of the note. */
  const atTop = () => EditorSelection.range(0, 3);

  /** From a match at the top to one in the middle, as find-next would. */
  const matchJumps = (state: EditorState, at: number) => state.update({ selection: EditorSelection.range(at, at + 3) }).state;

  /** A caret at the end of the note beside the selection, then dropped. */
  const addingThenDroppingACaret = (state: EditorState) => {
    const two = state.update({ selection: EditorSelection.create([state.selection.main, EditorSelection.cursor(state.doc.length)], 0) }).state;
    two.field(mermaidField);
    return two.update({ selection: EditorSelection.create([two.selection.main]) }).state;
  };

  /** From the top to the middle paragraph, and a caret two characters on. */
  const withCaretBeyond = (at: number) => EditorSelection.create([EditorSelection.range(0, at), EditorSelection.cursor(at + 2)], 0);

  /** Shift-Right on both ranges until the first reaches the second and they
   *  merge. */
  const merging = (state: EditorState, at: number) =>
    state.update({ selection: EditorSelection.create([EditorSelection.range(0, at + 3), EditorSelection.range(at + 2, at + 3)], 0) }).state;

  /** What selecting one more paragraph's first word reads among 2,000
   *  diagrams, with as many selected already as `count`, as Cmd-D does. */
  const addingARangeAfter = (count: number) => {
    const state = parsedState(doc(2_000), [EditorState.allowMultipleSelections.of(true), mermaidField]);
    const text = state.doc.toString();
    const words = Array.from({ length: count + 1 }, (_, i) => text.indexOf(`Paragraph ${pad(i)} `));
    const ranges = words.map((at) => EditorSelection.range(at, at + 9));
    const ready = parsed(state.update({ selection: EditorSelection.create(ranges.slice(0, count), count - 1) }).state);
    ready.field(mermaidField);
    return measureReads(() => ready.update({ selection: EditorSelection.create(ranges, count) }).state.field(mermaidField));
  };

  it("selecting one more word reads as much whatever the number selected", () => {
    const small = addingARangeAfter(20);
    const large = addingARangeAfter(200);
    expect(readsAsMuch(large, small), `${JSON.stringify(large)} against ${JSON.stringify(small)}`).toBe(true);
  });

  it.each([
    ["typing", typing, undefined],
    ["adding and dropping a caret beside a selection over half of them", addingThenDroppingACaret, fromTop],
    ["two ranges merging, one over half of them", merging, withCaretBeyond],
    ["a caret jump over half of them", caretJumps, undefined],
    ["a jump from one match to another over half of them", matchJumps, atTop],
    ["moving the caret", caretMoves, undefined],
    ["extending a selection that covers half of them", extending, fromTop],
  ] as const)("%s reads as much whatever the number of diagrams", (_name, run, selected) => {
    const small = readsWith(200, run, selected);
    const large = readsWith(2_000, run, selected);
    expect(readsAsMuch(large, small), `${JSON.stringify(large)} against ${JSON.stringify(small)}`).toBe(true);
  });
});
