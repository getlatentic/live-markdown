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

import { type EditorState, RangeSet, RangeValue, StateField } from "@codemirror/state";

import { treeEdits } from "./treeEdits";
import { nodesNamed, readAll, readChanges, type Reader } from "./treeRanges";
import { type NodeLike } from "./paint";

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

/** The definitions in a span, each read whole. */
const definitionsIn: Reader<Definition> = nodesNamed("LinkReference", (state, node) => {
  const label = node.getChild("LinkLabel");
  return label ? [new Definition(normalizeLabel(labelInner(state, label))).range(node.from, node.to)] : [];
});

interface Definitions {
  ranges: RangeSet<Definition>;
  /** How many definitions each label has. */
  counts: ReadonlyMap<string, number>;
  /** Every label the document defines. The same object for as long as the
   *  labels stay the same, so a reader can tell a change by identity. */
  labels: ReadonlySet<string>;
}

function readDefinitions(state: EditorState): Definitions {
  const ranges = readAll(state, definitionsIn);
  const counts = new Map<string, number>();
  for (const cursor = ranges.iter(); cursor.value; cursor.next()) counts.set(cursor.value.label, (counts.get(cursor.value.label) ?? 0) + 1);
  return { ranges, counts, labels: new Set(counts.keys()) };
}

/** `value` with the definitions an edit removed and added counted: the
 *  labels are rebuilt only when one gains its first definition or loses its
 *  last. */
function recount(value: Definitions, ranges: RangeSet<Definition>, removed: Definition[], added: Definition[]): Definitions {
  const delta = new Map<string, number>();
  for (const { label } of removed) delta.set(label, (delta.get(label) ?? 0) - 1);
  for (const { label } of added) delta.set(label, (delta.get(label) ?? 0) + 1);
  let labelsChanged = false;
  let counts: ReadonlyMap<string, number> = value.counts;
  for (const [label, change] of delta) {
    if (change === 0) continue;
    if (counts === value.counts) counts = new Map(value.counts);
    const was = counts.get(label) ?? 0;
    const now = was + change;
    if (now > 0) (counts as Map<string, number>).set(label, now);
    else (counts as Map<string, number>).delete(label);
    labelsChanged ||= was > 0 !== now > 0;
  }
  return { ranges, counts, labels: labelsChanged ? new Set(counts.keys()) : value.labels };
}

/**
 * The document's link definitions, kept up to date edit by edit: an edit
 * reads again only the blocks it can have changed (`treeRanges`), and counts
 * only the definitions those blocks held and hold, so a key costs the edited
 * blocks, not every block or definition of the document. Lezer resolves no
 * references itself, so the painter asks here.
 */
export const linkDefinitions = StateField.define<Definitions>({
  create: readDefinitions,
  update: (value, tr) => {
    const { ranges, removed, added } = readChanges(value.ranges, tr, definitionsIn);
    return ranges === value.ranges ? value : recount(value, ranges, removed, added);
  },
  provide: () => treeEdits,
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
  const key = referenceKey(link, state);
  return key !== null && definedLabels(state).has(key);
}

/** The normalized label a reference link resolves on, or null for a link
 *  with its own URL or with nothing to resolve. Collapsed `[text][]` and
 *  shortcut `[text]` resolve on their own label. */
export function referenceKey(link: NodeLike, state: EditorState): string | null {
  if (link.getChild("URL")) return null;
  const reference = link.getChild("LinkLabel");
  const explicit = reference ? labelInner(state, reference) : "";
  const key = explicit.trim() === "" ? (ownLabel(state, link) ?? "") : explicit;
  return key.trim() === "" ? null : normalizeLabel(key);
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
