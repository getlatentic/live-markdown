/**
 * A paste joins the line it lands in, as a word processor merges a pasted
 * paragraph into the one under the caret. The first pasted line drops its own
 * block marker when it lands in a heading or a list item, or after text: a
 * copied `# Other` pasted into a heading adds "Other" to that heading instead
 * of a literal `#`. A copied whole line (text ending in a line break) pasted at
 * the start of a heading or list item goes in above it, so the line keeps its
 * text.
 */

import { language } from "@codemirror/language";
import { EditorState, type ChangeSpec } from "@codemirror/state";

import { blockPrefixEnd, lineStructure } from "../core/lineStructure";

/** The changes that paste `text` over `from`–`to`, or null when it goes in as
 *  it is. */
export function placePaste(state: EditorState, from: number, to: number, text: string): ChangeSpec[] | null {
  const line = state.doc.lineAt(from);
  const structure = lineStructure(state, line);
  if (structure.inCode) return null;
  const prefixEnd = blockPrefixEnd(state, line);
  if (from < prefixEnd) return null;
  const marked = structure.heading !== null || structure.list !== null;
  if (marked && from === prefixEnd && text.endsWith("\n") && textFollows(state, to)) {
    return [{ from: line.from, insert: text }, { from, to }];
  }
  // A quote holds blocks: at its start, a pasted list or heading goes in it.
  if (!marked && state.sliceDoc(prefixEnd, from).trim() === "") return null;
  const joined = withoutBlockPrefix(state, text);
  return joined === text ? null : [{ from, to, insert: joined }];
}

function textFollows(state: EditorState, to: number): boolean {
  return state.sliceDoc(to, state.doc.lineAt(to).to).trim() !== "";
}

/** `text` without the block marker its first line starts with, as the
 *  editor's own grammar reads that line on its own. */
function withoutBlockPrefix(state: EditorState, text: string): string {
  const grammar = state.facet(language);
  if (!grammar) return text;
  const lineBreak = text.indexOf("\n");
  const probe = EditorState.create({
    doc: lineBreak === -1 ? text : text.slice(0, lineBreak),
    extensions: grammar.extension,
  });
  return text.slice(blockPrefixEnd(probe, probe.doc.line(1)));
}
