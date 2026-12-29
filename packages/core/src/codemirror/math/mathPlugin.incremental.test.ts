/**
 * The math kept up to date edit by edit is the math a fresh read of the
 * document gives, after any run of edits.
 */
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import type { DecorationSet } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";

import { fuzzCases, parsed, parsedState, randomEdit, SAMPLE, SAMPLES, seeded } from "../core/randomEdits";
import { editorDialect } from "../editorDialect";
import { computeDecorations, mathPlugin } from "./mathPlugin";
import type { MathWidget } from "./mathWidget";
import { measureReads, readsAsMuch, type Reads } from "../core/workCounters";
import { withParseBudget } from "../core/parseBudget";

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

  it.each([1, 2, 3, 4, 5, 6])("matches a fresh read beside HTML with a `$$` in it (seed %i)", (seed) => {
    const random = seeded(seed);
    let state = parsedState("a\n\n<div>\n$$\nb</div>\n\n$$\nx\n$$\n\n<!-- c\n$$y$$\n\n$$\n-->\n\n$$\nz\n$$\n", [mathPlugin]);
    for (let step = 0; step < 400; step++) {
      const spec = randomEdit(state, random);
      state = parsed(state.update(spec).state);
      expect(listed(state.field(mathPlugin).decorations), `step ${step}: ${JSON.stringify(spec.changes)}\n${state.doc}`).toEqual(listed(computeDecorations(state).decorations));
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

  /** A tag over three lines that hides a backtick, with math below: a key
   *  on its middle line makes it a tag or not, and so pairs the backtick. */
  const TAG_LINES = ["a <span", "title=v", 'data="`">', "$m$ `w"];
  const CONTAINERS = [
    ["a paragraph", (lines: string[]) => lines.join("\n")],
    ["a quote", (lines: string[]) => lines.map((line) => `> ${line}`).join("\n")],
    ["a list item", (lines: string[]) => lines.map((line, i) => (i === 0 ? `- ${line}` : `  ${line}`)).join("\n")],
  ] as const;
  const tagCases = CONTAINERS.flatMap(([container, wrap]) =>
    ["", "\n", "\n\nAfter $z$.\n"].flatMap((tail) =>
      [
        ["breaks", "title=v", "title=v="],
        ["mends", "title=v=", "title=v"],
      ].map(([change, before, after]) => [container, change, JSON.stringify(tail), wrap, before, after, tail] as const),
    ),
  );

  it.each(tagCases)("matches a fresh read in %s when a key on a tag's middle line %s it (%s after)", (_container, _change, _tail, wrap, before, after, tail) => {
    const lines = (middle: string) => [...Array.from({ length: 8 }, (_, i) => `p${i} $a_${i}$`), ...TAG_LINES.map((line) => (line === "title=v" ? middle : line))];
    let state = parsedState(wrap(lines(before)) + tail, [mathPlugin]);
    // One key at the end of "title=v": an "=" typed, or deleted.
    const at = state.doc.toString().indexOf("title=v") + "title=v".length;
    const changes = after.length > before.length ? { from: at, insert: "=" } : { from: at, to: at + 1 };
    state = parsed(state.update({ changes }).state);
    expect(listed(state.field(mathPlugin).decorations)).toEqual(listed(computeDecorations(state).decorations));
  });

  it.each([
    ["deleting the [ of", "p\n[x](y`z)\n$m$ `\nq", "[", 0, ""],
    ["typing the [ of", "p\nx](y`z)\n$m$ `\nq\n\nend\n", "x]", 0, "["],
    ["typing the ( of", "p\n[x]y`z)\n$m$ `\nq", "y`", 0, "("],
    ["typing the ] of a reference to", "[x[y`z]\n$m$ `\n", "[y", 0, "]"],
  ] as const)("matches a fresh read after %s a link whose destination or label holds a backtick", (_name, doc, near, offset, insert) => {
    // The link hides its backtick from code spans. Made or broken, the
    // backtick pairs differently with the one on the `$m$` line below.
    for (const budget of ["never runs out", "one chunk per transaction"] as const) {
      let state = parsedState(doc, [mathPlugin]);
      const from = doc.indexOf(near) + offset;
      const changes = insert ? { from, insert } : { from, to: from + 1 };
      state = withParseBudget(budget, () => parsed(state.update({ changes }).state));
      expect(listed(state.field(mathPlugin).decorations), budget).toEqual(listed(computeDecorations(state).decorations));
    }
  });

  it.each([
    ["deleting a w of www. breaks", "p www.a.com/x`y\n$m$ `\n", "ww.", 0, ""],
    ["typing the third w of www. makes", "p ww.a.com/x`y\n$m$ `\n", "ww.", 0, "w"],
    ["typing a letter before it breaks", "p www.a.com/x`y\n$m$ `\n", "www", 0, "x"],
    ["deleting the opening ^ breaks", "p ^ac`b^\n$m$ `\n", "^", 0, ""],
    ["typing a space in it breaks", "p ^ac`b^\n$m$ `\n", "c`", 0, " "],
    ["typing a space in a subscript breaks", "p ~ac`b~\n$m$ `\n", "c`", 0, " "],
  ] as const)("matches a fresh read when %s a bare URL, superscript or subscript holding a backtick", (_name, doc, near, offset, insert) => {
    // Each hides its backtick from code spans, as a link does.
    for (const budget of ["never runs out", "one chunk per transaction"] as const) {
      let state = parsedState(doc, [mathPlugin]);
      const from = doc.indexOf(near) + offset;
      const changes = insert ? { from, insert } : { from, to: from + 1 };
      state = withParseBudget(budget, () => parsed(state.update({ changes }).state));
      expect(listed(state.field(mathPlugin).decorations), budget).toEqual(listed(computeDecorations(state).decorations));
    }
  });

  it.each([
    ["breaks a list item's marker", "p `a $c$\n* q` r\n", "* q", 1, "|"],
    ["fills a quote's empty line", `${"> line $l$\n".repeat(40)}>\n> p \`a $c$\n>\n> q\` r\n`, ">\n> q", 1, "x"],
    ["fills a blank line", "p `a $c$\n\nq` r\n", "\n\nq", 1, "x"],
  ] as const)("matches a fresh read when a key that %s joins lines to the paragraph above", (_name, doc, near, offset, insert) => {
    // Apart, the backtick above pairs with nothing and `$c$` is math. Joined,
    // it pairs with the one below, on a line the key did not touch.
    for (const budget of ["never runs out", "one chunk per transaction"] as const) {
      let state = parsedState(doc, [mathPlugin]);
      state = withParseBudget(budget, () => parsed(state.update({ changes: { from: doc.indexOf(near) + offset, insert } }).state));
      expect(listed(state.field(mathPlugin).decorations), budget).toEqual(listed(computeDecorations(state).decorations));
    }
  });

  it.each([
    ["a table under it", "p `a one\nx y\n| - | - |\n| $c$ ` | d |\n"],
    ["a table with a row between", "p `a one\nx y\n| - | - |\n| e | f |\n| $c$ ` | d |\n"],
  ])("matches a fresh read when a key makes the lines below a paragraph %s, and reads only a key's lines otherwise", (_name, doc) => {
    // While the rows are paragraph text, the backtick above pairs with one
    // in a row and makes `$c$` code. A "|" on the line above the delimiter
    // row makes them a table, which changes the math of a row the key did
    // not touch.
    let state = parsedState(doc, [mathPlugin]);
    const at = doc.indexOf("x y") + 1;
    state = parsed(state.update({ changes: { from: at, insert: " |" } }).state);
    expect(listed(state.field(mathPlugin).decorations)).toEqual(listed(computeDecorations(state).decorations));
    // The span of a key in that paragraph runs past its end, over the line
    // break below it. While no block starts there, a key that makes none
    // still reads only its lines, however long the paragraph is.
    const long = (lines: number) => `p \`a one\n${Array.from({ length: lines }, (_, i) => `line ${n(i)} with $x_${i % 9}$ math`).join("\n")}\n${doc.slice(doc.indexOf("x y"))}`;
    const midLine = KEYS[0][1];
    expectReadsAsMuch(readsForKey(long(10_000), midLine), readsForKey(long(1_000), midLine));
  });

  it("matches a fresh read in a paragraph where tags, autolinks and escapes decide what is code", () => {
    const paragraph = Array.from({ length: 30 }, (_, i) =>
      [`line ${i} <span title="\`">$a_${i}$</span> and $b$`, `see <http://x\`y> then \`$c$\``, `an escaped \\\` before $d_${i}$`, `line ${i} with $x_${i}$`, ...TAG_LINES][i % 8],
    ).join("\n");
    const pieces = ["x", "`", "\\", "<", ">", '"', "'", " ", "$", "\n", "    ", "=", "v"];
    for (const [budget, tail] of [["never runs out", ""], ["never runs out", "\n"], ["one chunk per transaction", ""], ["one chunk per transaction", "\n"]] as const) {
      for (let seed = 1; seed <= 12; seed++) {
        const random = seeded(seed);
        let state = parsedState(paragraph + tail, [mathPlugin]);
        for (let step = 0; step < 150; step++) {
          const at = Math.floor(random() * (state.doc.length + 1));
          const remove = random() < 0.3 ? Math.min(state.doc.length - at, 1 + Math.floor(random() * 3)) : 0;
          const changes = { from: at, to: at + remove, insert: random() < 0.8 ? pieces[Math.floor(random() * pieces.length)] : "" };
          state = withParseBudget(budget, () => state.update({ changes }).state);
          if (random() < 0.5) state = parsed(state);
          const settled = parsed(state);
          expect(listed(settled.field(mathPlugin).decorations), `${budget}, ${JSON.stringify(tail)} after, seed ${seed}, step ${step}: ${JSON.stringify(changes)}`).toEqual(listed(computeDecorations(settled).decorations));
        }
      }
    }
  });

  /** What a key at `at(doc)` reads to bring the math up to date, the
   *  parse that settles the tree included: with a parse that keeps up, and
   *  with one a busy machine cuts short, which settles a transaction later. */
  const readsForKey = (doc: string, at: (doc: string) => number, insert = "x") =>
    (["never runs out", "one chunk per transaction"] as const).map((budget) => {
      const state = parsedState(doc, [mathPlugin]);
      return withParseBudget(budget, () => measureReads(() => parsed(state.update({ changes: { from: at(doc), insert } }).state).field(mathPlugin)));
    });
  /** Where the key goes, in a note that ends in `tail`: in the middle line,
   *  past its first word and at its start, where a key could begin a list
   *  item or heading; and at the paragraph's end. */
  const KEYS = [
    ["mid-line", (doc: string) => doc.lastIndexOf("\n", (doc.length >> 1) - 1) + 6],
    ["at a line's start", (doc: string) => doc.lastIndexOf("\n", (doc.length >> 1) - 1) + 1],
    ["at the paragraph's end", (doc: string, tail: string) => doc.length - tail.length],
  ] as const;
  const expectReadsAsMuch = (large: Reads[], small: Reads[]) => {
    for (const [i, reads] of large.entries()) expect(readsAsMuch(reads, small[i]), `${JSON.stringify(reads)} against ${JSON.stringify(small[i])}`).toBe(true);
  };
  /** What follows the paragraph: an edit's span runs to the next block or
   *  the document's end, past the paragraph's last line. */
  const TAILS = [
    ["with nothing after it", ""],
    ["ending in a line break", "\n"],
    ["with a paragraph after it", "\n\nThe end.\n"],
  ] as const;
  const KEYED_TAILS = KEYS.flatMap(([key, at]) => TAILS.map(([tail, text]) => [key, tail, at, text] as const));
  /** `i`, always as wide, so every size of a note has lines as long. */
  const n = (i: number) => String(i).padStart(6, "0");

  it.each(KEYED_TAILS)("reads as much for a key %s in a long paragraph whatever its length, %s", (_key, _tail, at, tail) => {
    const paragraph = (lines: number) => Array.from({ length: lines }, (_, i) => `line ${n(i)} of one paragraph, with *some* emphasis`).join("\n") + tail;
    expectReadsAsMuch(readsForKey(paragraph(10_000), (doc) => at(doc, tail)), readsForKey(paragraph(1_000), (doc) => at(doc, tail)));
  });

  it.each(KEYED_TAILS)("reads as much for a key %s in a long paragraph with a $ on every line whatever its length, %s", (_key, _tail, at, tail) => {
    const paragraph = (lines: number) => Array.from({ length: lines }, (_, i) => `line ${n(i)} costs $5 and $6`).join("\n") + tail;
    expectReadsAsMuch(readsForKey(paragraph(10_000), (doc) => at(doc, tail)), readsForKey(paragraph(1_000), (doc) => at(doc, tail)));
  });

  /** A link, bare URL, superscript and subscript with no backtick in them
   *  hide nothing, so a key beside them stays cheap. Their lines parse
   *  slowly, so the notes are shorter: tenfold still tells flat from linear. */
  it.each(KEYED_TAILS)("reads as much for a key %s in a long paragraph with links, URLs, superscripts and math on every line whatever its length, %s", (_key, _tail, at, tail) => {
    const paragraph = (lines: number) =>
      Array.from({ length: lines }, (_, i) => `line ${n(i)} has [a link](https://e.com/${n(i)}), www.e.com/${n(i)}, ^up^, ~dn~ and $x_${i % 9}$`).join("\n") + tail;
    expectReadsAsMuch(readsForKey(paragraph(3_000), (doc) => at(doc, tail)), readsForKey(paragraph(300), (doc) => at(doc, tail)));
  });

  it.each(KEYED_TAILS)("reads as much for a key %s in a long paragraph with math on every line whatever its length, %s", (_key, _tail, at, tail) => {
    const paragraph = (lines: number) => Array.from({ length: lines }, (_, i) => `line ${n(i)} with $x_${i % 9}$ math`).join("\n") + tail;
    expectReadsAsMuch(readsForKey(paragraph(10_000), (doc) => at(doc, tail)), readsForKey(paragraph(1_000), (doc) => at(doc, tail)));
  });

  const blocks = (units: number) => Array.from({ length: units }, (_, i) => `Text ${n(i)} with $a_${n(i)}$.\n\n$$\nx_${n(i)}\n$$\n`).join("\n");

  it("reads as much for a key in a block holding a blank line whatever the note's length", () => {
    const doc = (units: number) => `$$\na\n\nb\n$$\n\n${blocks(units)}`;
    expectReadsAsMuch(readsForKey(doc(4_000), () => 3), readsForKey(doc(400), () => 3));
  });

  /** At the end of a short note the tree steps depend on where the reparse
   *  leaves the last block in a shallow tree: 12 for 400 blocks, 18 for
   *  1,000. From a few thousand blocks on they grow by about a level for a
   *  note ten times as long, which is what this compares. */
  it("reads as much for a lone $$ typed below the last block whatever the note's length", () => {
    const doc = (units: number) => `${blocks(units)}\nThe end.\n`;
    expectReadsAsMuch(readsForKey(doc(25_000), (text) => text.length, "$$\n"), readsForKey(doc(2_500), (text) => text.length, "$$\n"));
  });

  it("reads as much for a key below a $$ left open above whatever the note's length", () => {
    const paragraphs = (units: number) => Array.from({ length: units }, (_, i) => `Text ${n(i)} with $a_${n(i)}$.`).join("\n\n");
    const doc = (units: number) => `$$\n\n${paragraphs(units)}\n`;
    const nearEnd = (text: string) => text.lastIndexOf("Text");
    expectReadsAsMuch(readsForKey(doc(4_000), nearEnd), readsForKey(doc(400), nearEnd));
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

  /** A `$$` typed at the top pairs every `$$` below differently, so the
   *  whole note below it is read again; blocks pasted lower down in the
   *  same transaction are part of that read and are not read once more. */
  it("reads blocks pasted below a newly opened $$ once, in the read of everything below it", () => {
    const run = (from: number, units: number) => Array.from({ length: units }, (_, i) => `Text ${n(from + i)} with $a$.\n\n$$\nx_${n(from + i)}\n$$\n`).join("\n");
    const head = run(0, 1_000) + "\n";
    const pasted = run(1_000, 1_000) + "\n";
    const tail = run(2_000, 100);
    const before = parsedState(head + tail, [mathPlugin]);
    let after = before;
    const both = measureReads(() => {
      after = parsed(before.update({ changes: [{ from: 0, insert: "$$\n" }, { from: head.length, insert: pasted }] }).state);
      after.field(mathPlugin);
    });
    const alreadyPasted = parsedState(head + pasted + tail, [mathPlugin]);
    const openedOnly = measureReads(() => parsed(alreadyPasted.update({ changes: { from: 0, insert: "$$\n" } }).state).field(mathPlugin));
    expect(listed(after.field(mathPlugin).decorations)).toEqual(listed(computeDecorations(after).decorations));
    expect(both.treeSteps).toBeLessThan(openedOnly.treeSteps * 1.1);
    expect(both.collectionSteps).toBeLessThan(openedOnly.collectionSteps * 1.1);
  });

  it("reads as much to paste whole blocks among blocks whatever the note's length", () => {
    const atMiddleLine = (text: string) => text.indexOf("\n\n", text.length >> 1) + 2;
    const pasted = "\n$$\npasted\n$$\n\nand $b$ after\n";
    expectReadsAsMuch(readsForKey(blocks(4_000), atMiddleLine, pasted), readsForKey(blocks(400), atMiddleLine, pasted));
  });
});
