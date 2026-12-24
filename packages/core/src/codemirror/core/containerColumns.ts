/**
 * Where a line's own content starts inside the quotes and list items around
 * it, in columns, as CommonMark counts them: a tab reaches the next multiple
 * of four, and a container may take only some of a tab's columns.
 */

import type { EditorState, Line } from "@codemirror/state";

export const TAB = 4;
/** An item's text may stand this far from its marker; further is code. */
const WIDEST_GAP = 4;
/** A `>` or a list marker may be indented this far in its container. */
const WIDEST_INDENT = 3;

type NodeLike = {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly parent: NodeLike | null;
  getChild(type: string): NodeLike | null;
};

/** A place in a line's text: the character at `index`, and the column. Inside
 *  a tab, `index` is the tab's and `column` is past where the tab starts. */
export type Place = { readonly index: number; readonly column: number };

/** Where a line's content starts, and whether the line carries the marks and
 *  indent of every container; a lazy line or one past their end does not. */
export type ContainerEnd = Place & { readonly inside: boolean };

/** `count` columns of spaces and tabs further along, or as many as there are. */
export function skipColumns(text: string, from: Place, count: number): Place {
  let { index, column } = from;
  const end = column + count;
  while (column < end) {
    const char = text[index];
    if (char !== " " && char !== "\t") break;
    const next = char === "\t" ? column + TAB - (column % TAB) : column + 1;
    if (next > end) return { index, column: end };
    column = next;
    index += 1;
  }
  return { index, column };
}

/** Past an item's marker at `mark`, given where its container's content
 *  starts on that line: where its own content starts, and the columns that
 *  later lines of the item are indented by. */
function passMarker(text: string, container: Place, mark: { from: number; to: number }): { content: Place; width: number } {
  const start = skipColumns(text, container, WIDEST_INDENT);
  const afterMark = { index: mark.to, column: start.column + (mark.to - mark.from) };
  const rest = skipColumns(text, afterMark, Infinity);
  const gap = rest.column - afterMark.column;
  const own = rest.index < text.length && gap <= WIDEST_GAP ? gap : 1;
  return { content: skipColumns(text, afterMark, own), width: afterMark.column + own - container.column };
}

function passQuoteMark(text: string, at: Place): Place {
  const mark = skipColumns(text, at, WIDEST_INDENT);
  return text[mark.index] === ">" ? skipColumns(text, { index: mark.index + 1, column: mark.column + 1 }, 1) : at;
}

/** Reads, for any line of `block`, the place where the content of the quotes
 *  and items around the block starts. The items are measured once. */
export function containerEnds(state: EditorState, block: { readonly parent: unknown }): (line: Line) => ContainerEnd {
  const containers: { markLine: number; mark: { from: number; to: number } | null; width: number }[] = [];

  /** Past the containers known so far, on a line inside them all. An item
   *  whose marker is on the line is passed with it. */
  const pass = (line: Line): ContainerEnd => {
    let at: Place = { index: 0, column: 0 };
    let inside = true;
    for (const { mark, markLine, width } of containers) {
      const from = at;
      if (!mark) {
        at = passQuoteMark(line.text, from);
        inside &&= at !== from;
      } else if (markLine === line.number) at = passMarker(line.text, from, mark).content;
      else {
        at = skipColumns(line.text, from, width);
        inside &&= at.column === from.column + width || at.index === line.length;
      }
    }
    return { ...at, inside };
  };

  const around: NodeLike[] = [];
  for (let node = block.parent as NodeLike | null; node; node = node.parent) {
    if (node.name === "Blockquote" || node.name === "ListItem") around.unshift(node);
  }
  for (const node of around) {
    const listMark = node.getChild("ListMark");
    if (node.name === "Blockquote" || !listMark) {
      containers.push({ markLine: 0, mark: null, width: 0 });
      continue;
    }
    const line = state.doc.lineAt(listMark.from);
    const mark = { from: listMark.from - line.from, to: listMark.to - line.from };
    containers.push({ markLine: line.number, mark, width: passMarker(line.text, pass(line), mark).width });
  }
  return pass;
}
