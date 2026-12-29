/** What the lines of a block have in front in a list item or a quote. */

import type { EditorState } from "@codemirror/state";

/** Spaces and the marks of the quote. */
export const linePrefix = (text: string): string => /^[\s>]*/.exec(text)![0];

/** The lines between two of a block, without its prefix. */
export function fencedText(state: EditorState, openerEnd: number, closerStart: number, prefix: string): string {
  const text = state.doc.sliceString(openerEnd + 1, closerStart - 1);
  return prefix === "" ? text : text.split("\n").map((line) => withoutPrefix(line, prefix)).join("\n");
}

/** An empty line can have less of the prefix than the others. A space behind
 *  the mark of a quote is part of the mark. */
export function withoutPrefix(line: string, prefix: string): string {
  if (!line.startsWith(prefix)) return line.slice(linePrefix(line).length);
  const text = line.slice(prefix.length);
  return prefix.endsWith(">") ? text.replace(/^ /, "") : text;
}

/** `line` behind `prefix`, for `withoutPrefix` to read back. */
export function withPrefix(line: string, prefix: string): string {
  if (line === "") return prefix.trimEnd();
  return `${prefix}${prefix.endsWith(">") && line.startsWith(" ") ? " " : ""}${line}`;
}
