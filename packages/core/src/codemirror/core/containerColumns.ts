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

/** The columns an item's content is indented by, from where its container's
 *  content starts on the marker's line. */
function itemWidth(text: string, container: Place, mark: { from: number; to: number }): number {
  const indent = skipColumns(text, container, WIDEST_INDENT);
  const afterMark = { index: mark.to, column: indent.column + (mark.to - mark.from) };
  const content = skipColumns(text, afterMark, Infinity);
  const gap = content.column - afterMark.column;
  const own = content.index < text.length && gap <= WIDEST_GAP ? gap : 1;
  return afterMark.column + own - container.column;
}

/** The place in `line` where the content of the containers around `block` starts. */
export function containerEnd(state: EditorState, line: Line, block: { readonly parent: unknown }): Place {
  const containers: NodeLike[] = [];
  for (let node = block.parent as NodeLike | null; node; node = node.parent) {
    if (node.name === "Blockquote" || node.name === "ListItem") containers.unshift(node);
  }
  const widths: number[] = [];
  /** Past the first `count` containers, on a line inside them all. */
  const pass = (text: string, count: number): Place => {
    let at: Place = { index: 0, column: 0 };
    for (let i = 0; i < count; i++) {
      if (containers[i].name === "ListItem") {
        at = skipColumns(text, at, widths[i]);
        continue;
      }
      const mark = skipColumns(text, at, WIDEST_INDENT);
      if (text[mark.index] !== ">") return at;
      at = skipColumns(text, { index: mark.index + 1, column: mark.column + 1 }, 1);
    }
    return at;
  };
  containers.forEach((item, i) => {
    const mark = item.getChild("ListMark");
    if (!mark) return widths.push(0);
    const markLine = state.doc.lineAt(mark.from);
    return widths.push(itemWidth(markLine.text, pass(markLine.text, i), { from: mark.from - markLine.from, to: mark.to - markLine.from }));
  });
  return pass(line.text, containers.length);
}
