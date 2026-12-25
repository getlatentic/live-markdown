/**
 * Bold, italic, struck text, inline code and links: where the text of each
 * starts and ends, between the markers that are hidden around it. The
 * painter hides what lies outside the text, and an edit that cuts the text
 * closes and opens the same markers.
 */

import type { EditorState } from "@codemirror/state";

import { linkResolves } from "./linkResolution";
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
}

const STYLED: ReadonlySet<string> = new Set(["StrongEmphasis", "Emphasis", "Strikethrough", "InlineCode"]);

/** `node` as a span, or null where it is none: a node of another kind, or
 *  brackets that link nowhere. */
export function inlineSpan(state: EditorState, node: NodeLike): InlineSpan | null {
  if (node.name === "Link") return linkSpan(state, node);
  if (!STYLED.has(node.name)) return null;
  const { firstChild: open, lastChild: close } = node;
  if (!open || !close || close.from < open.to) return null;
  return { name: node.name, from: node.from, to: node.to, textFrom: open.to, textTo: close.from };
}

/** A link that carries its address or the name of one, `[text](url)` or
 *  `[text][name]`, after its text. `[text]` alone is its own name, so a part
 *  of it links nowhere. */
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
  if (!url && !(named && linkResolves(link, state))) return null;
  return { name: link.name, from: link.from, to: link.to, textFrom: open.to, textTo: close.from };
}

/** The spans whose text `pos` is in or at the edge of, outer first. */
export function spansAround(state: EditorState, pos: number): InlineSpan[] {
  const tree = treeAt(state, pos);
  const found = new Map<number, InlineSpan>();
  for (const side of [-1, 1] as const) {
    for (let node = tree.resolveInner(pos, side) as unknown as NodeLike | null; node; node = node.parent) {
      const span = inlineSpan(state, node);
      if (span && span.textFrom <= pos && pos <= span.textTo) found.set(span.from, span);
    }
  }
  return [...found.values()].sort((a, b) => a.from - b.from);
}
