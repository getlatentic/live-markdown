import type { Line } from "@codemirror/state";

/**
 * Where the code on `line` begins, for a fence whose opening marks stand
 * `width` characters into their line. A fence in a list item or a quote
 * carries the container's prefix (spaces, `>`) on every line; the code
 * starts past as much of it as the opening fence is indented, and any
 * further indent is the code's own.
 */
export function fenceContentFrom(line: Line, width: number): number {
  const prefix = /^[ \t>]*/.exec(line.text)?.[0].length ?? 0;
  return line.from + Math.min(width, prefix);
}
