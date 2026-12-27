/**
 * Bold, italic, struck text, inline code, links and addresses in `<…>`, and the highlights and
 * wikilinks a scan finds: where the text of each
 * starts and ends, between the markers that are hidden around it. The
 * painter hides what lies outside the text, and an edit that cuts the text
 * closes and opens the same markers.
 */

import type { EditorState, Line } from "@codemirror/state";

import { inCode } from "./codeContext";
import { inlineScanRulesFacet } from "./inlineScan";
import { linkResolves } from "./linkResolution";
import { visitRange } from "./visitRange";
import type { NodeLike } from "./paint";
import { treeAt } from "./treeAt";

export interface InlineSpan {
  readonly name: string;
  /** The span, its markers included. */
  readonly from: number;
  readonly to: number;
  /** Its text, between the markers. */
  readonly textFrom: number;
  readonly textTo: number;
  /** What opens and closes a part of the text, where that is not the marker
   *  as written. */
  readonly part?: { readonly open: string; readonly close: string };
  /** It cannot go on past the end of its line. */
  readonly oneLine?: true;
}

/** The markers as written. */
export const openMarker = (state: EditorState, span: InlineSpan): string => state.sliceDoc(span.from, span.textFrom);
export const closeMarker = (state: EditorState, span: InlineSpan): string => state.sliceDoc(span.textTo, span.to);

/** Whether `text` between `<` and `>` is read as an address. */
export const isAddress = (text: string): boolean => ADDRESS.test(text);

/** What the parser takes for one. */
const ADDRESS = /^(?:[a-z][-\w+.]+:[^\s>]+|[a-z\d.!#$%&'*+/=?^_`{|}~-]+@[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)*)$/i;

/** Whether the text of a link is also the name of its address, in `[text][]`
 *  and `[text]`. */
export const isOwnName = (state: EditorState, span: InlineSpan): boolean => span.name === "Link" && /^\](?:\[\s*\])?$/.test(closeMarker(state, span));

/** The spans whose markers are text beside a space inside them. */
export const FLANKING: ReadonlySet<string> = new Set(["StrongEmphasis", "Emphasis", "Strikethrough"]);

const STYLED: ReadonlySet<string> = new Set([...FLANKING, "InlineCode", "Autolink"]);

/** `node` as a span, or null where it is none: a node of another kind, or
 *  brackets that link nowhere. */
export function inlineSpan(state: EditorState, node: NodeLike): InlineSpan | null {
  if (node.name === "Link") return linkSpan(state, node);
  if (!STYLED.has(node.name)) return null;
  const { firstChild: open, lastChild: close } = node;
  if (!open || !close || close.from < open.to) return null;
  const padding = node.name === "InlineCode" && isPadded(state.sliceDoc(open.to, close.from)) ? 1 : 0;
  return { name: node.name, from: node.from, to: node.to, textFrom: open.to + padding, textTo: close.from - padding };
}

/** Code with a space at both ends has them to keep its backticks apart: they
 *  are part of the markers, unless there is nothing else in it. */
export const isPadded = (code: string): boolean => /^[ \n][^]*[ \n]$/.test(code) && /[^ \n]/.test(code);

/** A link: its address or the name of one stands after its text, as in
 *  `[text](url)` and `[text][name]`. In `[text][]` and `[text]` the text is
 *  the name, so a part of it needs the name written out. */
function linkSpan(state: EditorState, link: NodeLike): InlineSpan | null {
  // One pass: the painter asks this of every link in view on every key.
  const open = link.firstChild;
  let close: NodeLike | null = null;
  let url = false;
  let named = false;
  for (let child = open?.nextSibling ?? null; child; child = child.nextSibling) {
    if (child.name === "LinkMark") close ??= child;
    else if (child.name === "URL") url = true;
    else if (child.name === "LinkLabel") named = state.sliceDoc(child.from + 1, child.to - 1).trim() !== "";
  }
  if (!open || !close || state.sliceDoc(open.to, close.from).trim() === "") return null;
  if (!url && (!linkResolves(link, state) || isDrawnWhole(state, link))) return null;
  return { name: link.name, from: link.from, to: link.to, textFrom: open.to, textTo: close.from, ...(url || named ? {} : { part: { open: "[", close: `][${state.sliceDoc(open.to, close.from)}]` } }) };
}

/** Whether a scan rule draws the brackets as one thing, as a footnote's. */
function isDrawnWhole(state: EditorState, { from, to }: NodeLike): boolean {
  const source = state.sliceDoc(from, to);
  return state.facet(inlineScanRulesFacet).some((rule) => !rule.text && [...source.matchAll(rule.pattern)].some((match) => match[0].length === source.length));
}

/** Where the hidden address of a link that began on a line above ends on
 *  `line`, when the line starts inside it, else null. */
export function linkTailEnd(state: EditorState, line: Line): number | null {
  if (line.from === 0 || !line.text.includes(")")) return null;
  for (let node = treeAt(state, line.from).resolveInner(line.from, 1) as unknown as NodeLike | null; node; node = node.parent) {
    if (node.name !== "Link" || node.from >= line.from) continue;
    const span = inlineSpan(state, node);
    return span && span.textTo < line.from && span.to <= line.to ? span.to : null;
  }
  return null;
}

/** The highlights and wikilinks on `line`; those that reach `pos`, if given. */
function scannedOnLine(state: EditorState, line: Line, pos?: number, within: { from: number; to: number } = line): InlineSpan[] {
  const spans: InlineSpan[] = [];
  for (const rule of state.facet(inlineScanRulesFacet)) {
    if (!rule.text) continue;
    for (const match of line.text.matchAll(rule.pattern)) {
      const from = line.from + match.index;
      const to = from + match[0].length;
      if ((pos !== undefined && from > pos) || from > within.to) break;
      if (to < within.from) continue;
      const text = pos !== undefined && to < pos ? null : rule.text(match);
      if (!text || inCode(treeAt(state, to), from) || inCode(treeAt(state, to), to - 1)) continue;
      spans.push({ name: rule.name, from, to, textFrom: from + text.from, textTo: from + text.to, part: { open: text.open, close: text.close }, oneLine: true });
    }
  }
  return spans;
}

const nested = (a: InlineSpan, b: InlineSpan): boolean =>
  a.to <= b.from || b.to <= a.from || (a.textFrom <= b.from && b.to <= a.textTo) || (b.textFrom <= a.from && a.to <= b.textTo);

/** The spans that reach `pos`, their markers included, outer first. */
export function spansTouching(state: EditorState, pos: number): InlineSpan[] {
  const tree = treeAt(state, pos);
  const found = new Map<number, InlineSpan>();
  for (const side of [-1, 1] as const) {
    for (let node = tree.resolveInner(pos, side) as unknown as NodeLike | null; node; node = node.parent) {
      const span = inlineSpan(state, node);
      if (span) found.set(span.from, span);
    }
  }
  const parsed = [...found.values()];
  const scanned = scannedOnLine(state, state.doc.lineAt(pos), pos).filter((span) => parsed.every((other) => nested(span, other)));
  return [...parsed, ...scanned].sort((a, b) => a.from - b.from);
}

/** Whether `pos` is in the text of `span` or at its edge. */
export const inText = (span: InlineSpan, pos: number): boolean => span.textFrom <= pos && pos <= span.textTo;

/** The spans whose text `pos` is in or at the edge of, outer first. */
export const spansAround = (state: EditorState, pos: number): InlineSpan[] => spansTouching(state, pos).filter((span) => inText(span, pos));

/** The spans in `from` to `to`, outer first. */
export function spansIn(state: EditorState, from: number, to: number): InlineSpan[] {
  const parsed: InlineSpan[] = [];
  visitRange(treeAt(state, to), from, to, (node) => {
    const span = inlineSpan(state, node.node as unknown as NodeLike);
    if (span && span.from >= from && span.to <= to) parsed.push(span);
    return true;
  });
  const scanned: InlineSpan[] = [];
  for (let line = state.doc.lineAt(from); ; line = state.doc.line(line.number + 1)) {
    for (const span of scannedOnLine(state, line, undefined, { from, to })) if (span.from >= from && span.to <= to && parsed.every((other) => nested(span, other))) scanned.push(span);
    if (line.to >= to) break;
  }
  return [...parsed, ...scanned].sort((a, b) => a.from - b.from || b.to - a.to);
}
