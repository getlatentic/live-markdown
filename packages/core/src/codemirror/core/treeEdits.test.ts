/**
 * What the state kept edit by edit reads again while the parse falls short
 * of an edit: nothing until a tree reaches past the edit's effect, then the
 * few lines around it, whatever the document's length.
 */
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState, type Range, RangeValue, StateField, type RangeSet } from "@codemirror/state";
import { afterEach, describe, expect, it } from "vitest";

import { computeDecorations, mathPlugin } from "../math/mathPlugin";
import { mermaidField } from "../mermaid/mermaidPlugin";
import { tableField } from "../table/tableField";
import { definedLabels, linkDefinitions } from "./linkResolution";
import { setParseBudget } from "./parseBudget";
import { parsed, parsedState } from "./randomEdits";
import { parsedSoFar } from "./treeAt";
import { treeEdits } from "./treeEdits";
import { nodesNamed, readAfter, readAll } from "./treeRanges";

class Text extends RangeValue {
  constructor(readonly text: string) {
    super();
  }
}

const paragraphs = nodesNamed<Text>("Paragraph", (state, node): Range<Text>[] => [new Text(state.sliceDoc(node.from, node.to)).range(node.from, node.to)]);
const paragraphField = StateField.define<RangeSet<Text>>({ create: (state) => readAll(state, paragraphs), update: (value, tr) => readAfter(value, tr, paragraphs), provide: () => treeEdits });

function listed(set: RangeSet<Text>): string[] {
  const rows: string[] = [];
  for (const cursor = set.iter(); cursor.value; cursor.next()) rows.push(`${cursor.from}-${cursor.to} ${cursor.value.text}`);
  return rows;
}

const marks = (set: ReturnType<typeof computeDecorations>): string[] => {
  const rows: string[] = [];
  set.decorations.between(0, Number.MAX_SAFE_INTEGER, (from, to) => void rows.push(`${from}-${to}`));
  return rows;
};

let restore: (() => void) | null = null;
const busy = () => (restore = setParseBudget("one chunk per transaction"));
afterEach(() => {
  restore?.();
  restore = null;
});

/** A state whose creation parse ran out of time after its first chunk. */
function cutShortState(doc: string, extensions: unknown[]): EditorState {
  busy();
  const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage }), ...(extensions as never[])] });
  restore?.();
  restore = null;
  return state;
}

describe("a field built on a tree cut short", () => {
  it("reads a paragraph whose quote the cut dropped, after a key at the top", () => {
    const state = cutShortState("x\n\n> \n> after", [paragraphField]);
    const after = state.update({ changes: { from: 0, insert: "y" } }).state.update({}).state;
    expect(listed(after.field(paragraphField))).toEqual(listed(readAll(after, paragraphs)));
  });

  it("reads a definition in the block the cut dropped, after a key at the top", () => {
    const state = cutShortState("See [d].\n\n> \n> [d]: /u", [linkDefinitions]);
    const after = state.update({ changes: { from: 0, insert: "y" } }).state.update({}).state;
    expect([...definedLabels(after)]).toEqual(["d"]);
  });

  it("reads math as code once the parse reaches a fence below the cut", () => {
    const doc = `${"p\n\n".repeat(50)}\`\`\`\nlet s = $a$;\n\`\`\`\n`;
    const state = parsed(cutShortState(doc, [mathPlugin]).update({ changes: { from: 0, insert: "x" } }).state);
    expect(marks(state.field(mathPlugin))).toEqual(marks(computeDecorations(state)));
  });
});

describe("an edit the parse has not reached", () => {
  const quote = (lines: number) => Array.from({ length: lines }, (_, i) => `> quoted paragraph ${i} with *emphasis*\n>`).join("\n") + "\n";

  it("is read once a tree reaches past it, and only around it", () => {
    let state = parsedState(quote(2_000), [paragraphField]);
    busy();
    const at = state.doc.line(3_000).to;
    state = state.update({ changes: { from: at, insert: "x" } }).state;
    const waiting = state.field(treeEdits);
    expect(waiting.reach).toBeLessThan(at);
    expect(waiting.spans).toEqual([]);
    state = parsed(state);
    const { spans } = state.field(treeEdits);
    expect(spans).not.toBeNull();
    for (const span of spans ?? []) expect(state.doc.lineAt(span.to).number - state.doc.lineAt(span.from).number).toBeLessThan(6);
    expect(spans?.some((span) => span.from <= at && at <= span.to)).toBe(true);
    expect(listed(state.field(paragraphField))).toEqual(listed(readAll(state, paragraphs)));
  });

  it("stays a few lines when a second edit lands far below before the parse catches up", () => {
    let state = parsedState(quote(2_000), [paragraphField]);
    busy();
    state = state.update({ changes: { from: state.doc.line(5).to, insert: "x" } }).state;
    state = state.update({ changes: { from: state.doc.line(3_500).to, insert: "y" } }).state;
    state = parsed(state);
    for (const span of state.field(treeEdits).spans ?? []) expect(state.doc.lineAt(span.to).number - state.doc.lineAt(span.from).number).toBeLessThan(6);
    expect(listed(state.field(paragraphField))).toEqual(listed(readAll(state, paragraphs)));
  });

  it("does not hold back what the parser newly reaches", () => {
    const doc = "intro\n\n" + quote(2_000);
    let state = cutShortState(doc, [paragraphField]);
    const reached = state.field(treeEdits).reach;
    expect(reached).toBeLessThan(doc.length);
    state = parsed(state);
    expect(listed(state.field(paragraphField))).toEqual(listed(readAll(state, paragraphs)));
  });
});

describe("a parse that stops partway", () => {
  // `treeEdits` reads what the parser reaches from where readers stopped,
  // not from the start of the block there: it relies on this.
  const body = Array.from({ length: 400 }, (_, i) => `l${i} $m$ and \`code\``).join("\n");
  const above = "Filler.\n\n".repeat(150);
  const shapes = [
    ["a paragraph", `${above}p \`open\n${body}\nclose\` end`],
    ["a list item", `${above}- p \`open\n${body.replace(/^/gm, "  ")}\n  close\` end`],
    ["a quote", `${above}> p \`open\n${body.replace(/^/gm, "> ")}\n> close\` end`],
    ["a fence", `${above}\`\`\`\n${body}\n\`\`\``],
  ] as const;

  it.each(shapes)("inside %s finishes the block it stops in", (_shape, block) => {
    const doc = `${block}\n\nAfter.\n`;
    const { tree, reach } = parsedSoFar(EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] }));
    const end = doc.indexOf("\n\nAfter.");
    expect(reach).toBeGreaterThan(above.length);
    expect(reach).toBeLessThan(end);
    let top = tree.resolveInner(reach, 1);
    while (top.parent && !top.parent.type.isTop) top = top.parent;
    expect(top.to).toBe(end);
  });
});

describe("an edit undone while the parse is cut short", () => {
  const between = Array.from({ length: 2_000 }, (_, i) => `Paragraph ${i}.\n`).join("\n");

  /** A key at `at`, then Backspace, each followed by a parse that moves on
   *  past the key but stops short of the end; then the parse finishes. */
  function keyThenBackspace(state: EditorState, at: number): EditorState {
    busy();
    for (const changes of [{ from: at, insert: "x" }, { from: at, to: at + 1 }]) {
      state = state.update({ changes }).state;
      ensureSyntaxTree(state, at + 200, 5_000);
      state = state.update({}).state;
    }
    restore?.();
    restore = null;
    return parsed(state);
  }

  const rangesOf = (set: RangeSet<RangeValue>): string[] => {
    const rows: string[] = [];
    for (const cursor = set.iter(); cursor.value; cursor.next()) rows.push(`${cursor.from}-${cursor.to}`);
    return rows;
  };

  it("reads the restored text, in a paragraph", () => {
    const doc = `Intro\n\nOne paragraph.\n\n${between}`;
    const state = keyThenBackspace(parsedState(doc, [paragraphField]), doc.indexOf("paragraph."));
    expect(state.doc.toString()).toBe(doc);
    expect(listed(state.field(paragraphField))).toEqual(listed(readAll(state, paragraphs)));
  });

  it("reads the restored text, in text the parser reached while an edit below it waited, both undone", () => {
    const doc = `Intro\n\n${between}\nMiddle paragraph.\n\n${between}\nLast paragraph.\n`;
    let state = cutShortState(doc, [paragraphField]);
    const middle = doc.indexOf("Middle") + 6;
    expect(state.field(treeEdits).reach).toBeLessThan(middle);
    busy();
    state = state.update({ changes: { from: doc.indexOf("Last") + 4, insert: "y" } }).state;
    state = state.update({ changes: { from: middle, insert: "x" } }).state;
    ensureSyntaxTree(state, middle + 200, 5_000);
    state = state.update({}).state;
    expect(state.field(treeEdits).reach).toBeGreaterThan(middle);
    const last = state.doc.toString().indexOf("Lasty") + 4;
    state = state.update({ changes: [{ from: middle, to: middle + 1 }, { from: last, to: last + 1 }] }).state;
    restore?.();
    restore = null;
    state = parsed(state);
    expect(listed(state.field(paragraphField))).toEqual(listed(readAll(state, paragraphs)));
  });

  it("reads the restored text, in a link definition a table refers to", () => {
    const doc = `Intro\n\n[lab]: /x\n\n${between}\n| Ref |\n| --- |\n| [lab] |\n`;
    const state = keyThenBackspace(parsedState(doc, [linkDefinitions, tableField]), doc.indexOf("[lab]:") + 4);
    const fresh = parsedState(doc, [linkDefinitions, tableField]);
    expect([...definedLabels(state)]).toEqual([...definedLabels(fresh)]);
    const cells = (from: EditorState) => [...rangesOf(from.field(tableField) as never)].map((range) => {
      const [start] = range.split("-");
      return JSON.stringify((from.field(tableField).iter(Number(start)).value?.spec.widget as { data: unknown }).data);
    });
    expect(cells(state)).toEqual(cells(fresh));
  });

  it("reads the restored text, in a line of display math", () => {
    const doc = `Intro\n\n$$a+b$$\n\n${between}\n$c$\n`;
    const state = keyThenBackspace(parsedState(doc, [mathPlugin]), doc.indexOf("$$a"));
    expect(marks(state.field(mathPlugin))).toEqual(marks(computeDecorations(state)));
  });

  it("reads the restored text, in the info of a diagram's fence", () => {
    const doc = `Intro\n\n\`\`\`mermaid\ngraph TD\n  a --> b\n\`\`\`\n\n${between}\n`;
    const state = keyThenBackspace(parsedState(doc, [mermaidField]), doc.indexOf("mermaid"));
    expect(rangesOf(state.field(mermaidField).fences as never)).toEqual(rangesOf(parsedState(doc, [mermaidField]).field(mermaidField).fences as never));
  });
});
