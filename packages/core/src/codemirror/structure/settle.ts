/**
 * What follows every edit the core makes: the edited region is read again,
 * the items it left as text are restored where they can be, the ordered
 * lists are numbered, and the result must keep the reading of every line
 * the key does not act on. The parser, not the edit, says what the lines
 * are: which paragraph a line continues, where a list ends.
 */

import { type ChangeSet, type EditorState, MapMode } from "@codemirror/state";

import { restoreFormerItems } from "./formerItems";
import { MARKER_START } from "./markers";
import { textStaysText } from "./textStaysText";
import { keepsReading } from "./keepsReading";
import type { Item, Region } from "./model";
import { numbersPastChange, renumber, snapshot, type Was } from "./numbers";
import { printRegion } from "./print";
import { readSpan } from "./read";
import type { Grow, Lines } from "./window";

export interface Settled {
  /** The edit and everything after it, from the document before the edit. */
  changes: ChangeSet;
  /** What came after the edit, from the document the edit made. */
  then: ChangeSet;
}

/** What a key makes: its changes, and where the caret goes after them. */
export interface Edited {
  changes: ChangeSet;
  caret: number;
}

/** A plain edit the settled one starts from, such as a selection the key
 *  deletes first: the lines after it read as the plain edit leaves them,
 *  which settling need not undo. */
export interface Baseline {
  /** The document with the plain edit made. */
  state: EditorState;
  /** From that document back to the one the key acts on. */
  undo: ChangeSet;
  /** How many fewer lines the plain edit leaves the document. */
  joined: number;
}

/** How far settling goes beyond numbering. */
export interface SettleOptions {
  /** The guard also accepts what this plain edit leaves. */
  baseline?: Baseline;
  /** Escape text the edit would make an item. Default true. */
  escapes?: boolean;
  /** Restore items the edit leaves as text by their number and, with
   *  "markers", by moving their marker in. Default "markers". */
  restores?: "numbers" | "markers";
  /** The edit itself can put code on its own lines, as a paste does. */
  addsCode?: boolean;
  /** Lines pasted where they were cut from can bring back the item the ones
   *  after them count on from. */
  keepsCounted?: boolean;
}

/** Settle `edit`, which acts on the lines `own` of `state`, reading the
 *  lines `window`. Null when the result would change how another line
 *  reads, both from `state` and from the document a baseline leaves; a
 *  larger window where it reaches past this one. */
export function settle(state: EditorState, edit: ChangeSet, own: Lines, window: Lines, { baseline, escapes = true, restores = "markers", addsCode = false, keepsCounted = false }: SettleOptions = {}): Settled | Grow | null {
  const before = readSpan(state, window.first, window.last);
  const was = snapshot(before);
  const edited = state.update({ changes: edit }).state;
  const escaped = !escapes ? edited.changes([]) : textStaysText(edited, textMarkers(state, before, edit, own));
  const escapedState = edited.update({ changes: escaped }).state;
  const formerItems = [...mapped(was, edit, escaped).keys()];
  const restored = restoreFormerItems(escapedState, formerItems, restores === "markers");
  const fixes = escaped.compose(restored);
  const fixedState = escapedState.update({ changes: restored }).state;
  const toFixed = edit.compose(fixes);
  const found = mapped(was, edit, fixes);
  const startAt = toFixed.mapPos(state.doc.line(before.firstLine).from, -1);
  const endAt = toFixed.mapPos(state.doc.line(before.firstLine + before.count - 1).to, 1);
  const region = readSpan(fixedState, fixedState.doc.lineAt(startAt).number, fixedState.doc.lineAt(endAt).number);
  // A marker the edit leaves in place may read as text now. An item whose
  // marker stands above the region is one still.
  const marked = new Set(region.lines.flatMap((line) => line.containers.map((container) => (container.kind === "item" ? container.markAt : null))));
  const stillItems = new Set([...found].filter(([at]) => marked.has(at)).map(([, entry]) => entry.item));
  const wasOf = (item: Item) => (item.markAt === null ? undefined : found.get(item.markAt));
  const stillItem = (item: Item) => stillItems.has(item);
  const grow = renumber(region, wasOf, stillItem, keepsCounted);
  if (grow) return { grow };
  if (window.last < state.doc.lines && numbersPastChange(before, region, wasOf, stillItem)) return { grow: "below" };
  const numbered = fixedState.changes(printRegion(fixedState, region).changes);
  const then = fixes.compose(numbered);
  const changes = edit.compose(then);
  let kept = keepsReading(state, changes, own, window, addsCode);
  if (kept === false && baseline) {
    const lines = (range: Lines) => ({ first: range.first, last: range.last - baseline.joined });
    kept = keepsReading(baseline.state, baseline.undo.compose(changes), lines(own), lines(window));
  }
  if (kept === false) return null;
  return kept === true ? { changes, then } : kept;
}

/** Where the lines of `region` outside `own` that read as text and start
 *  as a marker would stand after `edit`. */
function textMarkers(state: EditorState, region: Region, edit: ChangeSet, own: Lines): number[] {
  const at: number[] = [];
  region.lines.forEach((line, i) => {
    const number = region.firstLine + i;
    if ((number >= own.first && number <= own.last) || line.marks.size > 0 || line.leaf !== "Paragraph") return;
    const start = state.doc.line(number).to - line.text.trimStart().length;
    if (MARKER_START.test(line.text.trimStart())) at.push(edit.mapPos(start, 1));
  });
  return at;
}

/** The items from before whose markers `edit` keeps, by where they stand
 *  after it and then `fixes`. The fixes are settle's own: they renumber a
 *  marker, move it or put an empty line above it, never delete one, so a
 *  marker's start maps through them behind what they put in. */
function mapped(was: ReadonlyMap<number, Was>, edit: ChangeSet, fixes: ChangeSet): Map<number, Was> {
  const found = new Map<number, Was>();
  for (const [at, entry] of was) {
    const now = edit.mapPos(at, 1, MapMode.TrackAfter);
    if (now !== null) found.set(fixes.mapPos(now, 1), entry);
  }
  return found;
}
