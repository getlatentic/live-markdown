/**
 * Does a bracketed span actually link anywhere?
 *
 * Lezer emits a `Link` node for EVERY `[…]` it sees, resolved or not. CommonMark
 * makes `[label]` a link only when the document also carries a matching
 * `[label]: url` definition, and the parser leaves that lookup to its consumer —
 * so "there is a Link node here" is not the same claim as "this is a link".
 *
 * Treating the two as one hid the brackets out of ordinary prose: `arr[0]` drew
 * as `arr0`, `see [3]` as `see 3`, and every optional argument in a pasted LaTeX
 * block vanished (`\begin{tikzpicture}[scale=0.42]` → `\begin{tikzpicture}scale=0.42`).
 * The document was intact; only the rendering lied, which is the worse failure —
 * nothing looked broken enough to report.
 */

import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Range, RangeSet, RangeValue, StateField } from "@codemirror/state";

import { readAfter, readAll, type Reader } from "./treeRanges";
import { type NodeLike } from "./paint";

/** Block containers a `[label]: url` definition can sit inside. Inline nodes are
 *  not descended into — a definition is a block construct, so stopping at the
 *  paragraph level keeps the read to blocks, not every node. */
const DEFINITION_CONTAINERS = new Set([
  "Document",
  "Blockquote",
  "BulletList",
  "OrderedList",
  "ListItem",
]);

/** CommonMark label matching: case-folded, whitespace-collapsed, trimmed. */
function normalizeLabel(label: string): string {
  return label.trim().replace(/\s+/g, " ").toLowerCase();
}

/** A `LinkLabel` node's text without its enclosing brackets. */
function labelInner(state: EditorState, label: NodeLike): string {
  return state.sliceDoc(label.from + 1, label.to - 1);
}

/** One `[label]: url` definition, by its normalized label. */
class Definition extends RangeValue {
  constructor(readonly label: string) {
    super();
  }
  override eq(other: Definition): boolean {
    return other.label === this.label;
  }
}

/** Whether `span` holds a `]:` on one line, which every definition does.
 *  The text is cheaper to scan than the tree to walk: an edit inside one
 *  long list re-reads the whole list. */
function mayDefine(state: EditorState, span: { from: number; to: number }): boolean {
  for (const text = state.doc.iterRange(span.from, span.to); !text.next().done; ) {
    if (!text.lineBreak && text.value.includes("]:")) return true;
  }
  return false;
}

/** The definitions in a span, each read whole. A span with no `]:` has
 *  none inside, so only its ends are walked, for a definition touching one. */
const definitionsIn: Reader<Definition> = (state, tree, span) => {
  const ranges: Range<Definition>[] = [];
  const widened = { ...span };
  const walk = (from: number, to: number): void =>
    tree.iterate({
      from,
      to,
      enter: (node) => {
        if (node.name !== "LinkReference") return DEFINITION_CONTAINERS.has(node.name);
        const label = node.node.getChild("LinkLabel");
        if (label) ranges.push(new Definition(normalizeLabel(labelInner(state, label))).range(node.from, node.to));
        widened.from = Math.min(widened.from, node.from);
        widened.to = Math.max(widened.to, node.to);
        return false;
      },
    });
  if (mayDefine(state, span)) walk(span.from, span.to);
  else {
    walk(span.from, span.from);
    walk(span.to, span.to);
  }
  return { ranges, span: widened };
};

interface Definitions {
  ranges: RangeSet<Definition>;
  /** Every label the document defines. The same object for as long as the
   *  labels stay the same, so a reader can tell a change by identity. */
  labels: ReadonlySet<string>;
}

function labelsOf(ranges: RangeSet<Definition>): Set<string> {
  const labels = new Set<string>();
  for (const cursor = ranges.iter(); cursor.value; cursor.next()) labels.add(cursor.value.label);
  return labels;
}

function readDefinitions(state: EditorState): Definitions {
  const ranges = readAll(state, definitionsIn);
  return { ranges, labels: labelsOf(ranges) };
}

function sameLabels(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const label of a) if (!b.has(label)) return false;
  return true;
}

/** `ranges` without the definitions past the end of the parsed tree. Text
 *  the parser has not reached again may mean something else now: a fence
 *  above makes code of it. */
function parsedOnly(ranges: RangeSet<Definition>, state: EditorState): RangeSet<Definition> {
  const parsedTo = syntaxTree(state).length;
  let past = false;
  ranges.between(parsedTo, state.doc.length, (_from, to) => {
    past = to > parsedTo;
    return !past && undefined;
  });
  return past ? ranges.update({ filterFrom: parsedTo, filter: (_from, to) => to <= parsedTo }) : ranges;
}

/**
 * The document's link definitions, kept up to date edit by edit: an edit
 * reads again only the blocks it can have changed (`treeRanges`), so a key
 * costs the edited blocks and the definitions, not every block of the
 * document. Lezer resolves no references itself, so the painter asks here.
 */
export const linkDefinitions = StateField.define<Definitions>({
  create: readDefinitions,
  update: (value, tr) => {
    const ranges = parsedOnly(readAfter(value.ranges, tr, definitionsIn), tr.state);
    if (ranges === value.ranges) return value;
    const labels = labelsOf(ranges);
    return { ranges, labels: sameLabels(labels, value.labels) ? value.labels : labels };
  },
});

const labelsWithoutField = new WeakMap<EditorState, ReadonlySet<string>>();

/** Every label the document defines, as far as it is parsed. The painter
 *  installs the field; a state without it (source mode) is read once. */
export function definedLabels(state: EditorState): ReadonlySet<string> {
  const field = state.field(linkDefinitions, false);
  if (field) return field.labels;
  let labels = labelsWithoutField.get(state);
  if (!labels) {
    labels = readDefinitions(state).labels;
    labelsWithoutField.set(state, labels);
  }
  return labels;
}

/** The text between a link's own `[` and `]` marks, or null when it has none. */
function ownLabel(state: EditorState, link: NodeLike): string | null {
  let open: NodeLike | null = null;
  let close: NodeLike | null = null;
  for (let child = link.firstChild; child; child = child.nextSibling) {
    if (child.name !== "LinkMark") continue;
    const mark = state.sliceDoc(child.from, child.to);
    if (mark === "[" && !open) open = child;
    else if (mark === "]" && !close) close = child;
  }
  if (!open || !close || close.from <= open.to) return null;
  return state.sliceDoc(open.to, close.from);
}

/**
 * Does this `Link` render as a link — or as the literal brackets the author typed?
 *
 * True for an inline `[text](url)`, and for a reference link whose label the
 * document defines. False for the shortcut form with nothing to resolve against,
 * which is most `[…]` in prose.
 */
export function linkResolves(link: NodeLike, state: EditorState): boolean {
  if (link.getChild("URL")) return true;
  const reference = link.getChild("LinkLabel");
  const explicit = reference ? labelInner(state, reference) : "";
  // Collapsed `[text][]` and shortcut `[text]` both resolve on their own label.
  const key = explicit.trim() === "" ? (ownLabel(state, link) ?? "") : explicit;
  return key.trim() !== "" && definedLabels(state).has(normalizeLabel(key));
}

/**
 * Does the link render any visible label text? Whitespace-only counts as
 * invisible — for `[](url)` / `[ ](url)` the URL is the link's entire visible
 * content, and hiding it (with the marks already hidden) left an invisible,
 * unclickable dead zone.
 */
export function linkHasVisibleLabel(link: NodeLike, state: EditorState): boolean {
  return (ownLabel(state, link) ?? "").trim() !== "";
}
