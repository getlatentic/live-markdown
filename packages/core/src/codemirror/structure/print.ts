/**
 * Write a region's lines back as markdown. A line whose containers, marks
 * and text are as they were read keeps its source byte for byte (spec I4);
 * every other line is written from its containers.
 */

import type { ChangeSpec, EditorState, Line } from "@codemirror/state";

import { type ModelLine, type Region, itemWidth, prefixSignature, signature } from "./model";

/** Text written over `from` to `to`. */
export interface Replacement {
  from: number;
  to: number;
  insert: string;
}

export function printLine(line: ModelLine): string {
  if (line.source !== null && signature(line) === line.read) return line.source;
  const prefix = line.spelled?.shape === prefixSignature(line) ? line.spelled.prefix : writtenPrefix(line);
  if (line.text === "" && line.spacesInCode) return prefix + line.spacesInCode;
  if (line.text === "") return line.forTyping ? prefix : prefix.trimEnd() + spacesAfterMarker(line);
  return prefix + line.text;
}

/** The prefix of a line's containers, written from them. */
function writtenPrefix(line: ModelLine): string {
  let prefix = "";
  for (const container of line.containers.slice(0, line.written)) {
    if (container.kind === "quote") prefix += "> ";
    else if (line.marks.has(container)) prefix += " ".repeat(container.indent) + container.marker + " ".repeat(container.padding);
    else prefix += " ".repeat(itemWidth(container));
  }
  return prefix;
}

const EMPTY_ITEM = /(?:[-+*]|\d+[.)])(?:[ \t]+\[[ xX]\])?([ \t]*)$/;

/** The spaces after an empty item's marker. One written empty keeps the
 *  spaces it has, as the user typed them. One an edit empties gets a space:
 *  without it the marker is drawn as text, and as a heading's underline
 *  below a paragraph. */
function spacesAfterMarker(line: ModelLine): string {
  const innermost = line.containers[line.written - 1];
  if (!innermost || innermost.kind === "quote" || !line.marks.has(innermost)) return "";
  return EMPTY_ITEM.exec(line.source ?? "")?.[1] ?? " ";
}

export interface Printed {
  changes: ChangeSpec;
  /** Where each of the region's lines starts in the document after `changes`. */
  lineStarts: number[];
  /** Each line as printed. */
  texts: string[];
}

/** The changes that write `region` over the lines it was read from. Each
 *  line is written over the line it was read as, changing only the
 *  characters that differ, so positions in what stays, a marker's among
 *  them, map through; a line an operation made goes in after the line
 *  before it. */
export function printRegion(state: EditorState, region: Region): Printed {
  const texts = region.lines.map(printLine);
  const old = Array.from({ length: region.count }, (_, i) => state.doc.line(region.firstLine + i));
  const changes: ChangeSpec[] = [];
  let next = 0;
  let previous: Line | null = null;
  region.lines.forEach((line, i) => {
    if (line.origin === null) {
      changes.push(previous ? { from: previous.to, insert: state.lineBreak + texts[i] } : { from: old[0].from, insert: texts[i] + state.lineBreak });
      return;
    }
    for (; next < line.origin; next++) changes.push(removed(state, old[next]));
    previous = old[next++];
    changes.push(...difference(previous.text, texts[i], previous.from));
  });
  for (; next < old.length; next++) changes.push(removed(state, old[next]));
  const lineStarts: number[] = [];
  let at = old[0].from;
  for (const text of texts) {
    lineStarts.push(at);
    at += text.length + state.lineBreak.length;
  }
  return { changes, lineStarts, texts };
}

/** A line that goes, with the break before it, or after it on the first line. */
function removed(state: EditorState, line: Line): ChangeSpec {
  return line.from > 0 ? { from: line.from - state.lineBreak.length, to: line.to } : { from: line.from, to: Math.min(line.to + state.lineBreak.length, state.doc.length) };
}

/** The change from `old` to `written`, both starting at `from`, as narrow as it can be. */
export function difference(old: string, written: string, from: number): Replacement[] {
  let head = 0;
  while (head < old.length && head < written.length && old[head] === written[head]) head++;
  let tail = 0;
  while (tail < old.length - head && tail < written.length - head && old[old.length - 1 - tail] === written[written.length - 1 - tail]) tail++;
  if (head === old.length && head === written.length) return [];
  return [{ from: from + head, to: from + old.length - tail, insert: written.slice(head, written.length - tail) }];
}
