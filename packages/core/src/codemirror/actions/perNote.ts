/** Actions performed at every place of notes, and what each broke. */

import { history, undo } from "@codemirror/commands";
import { Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { richCopy } from "../clipboard/copyRich";
import { parseWhole } from "../core/editorTestHarness";
import { formExtension, htmlExtension, mathExtension } from "../extensions";
import { marked, mount, type, unmount } from "../lineKeys/drive";
import { pauses } from "../lineKeys/pause";
import { caretCanRest } from "../seen/seen";
import type { Action } from "./actions";
import { broken, brokenByTyping, read } from "./laws";
import { type Place, placesIn } from "./notes";

export interface Finding {
  action: string;
  before: string;
  after: string;
  problem: string;
}

export interface Survey {
  findings: Finding[];
  performed: number;
  changed: number;
  /** The names of the edits made, by the action that made them. */
  events: Map<string, Set<string>>;
}

/** A caret comes to its place as the reader sends it there, and rests where
 *  the editor lets it. */
const select = (view: EditorView, { from, to }: Place): void => view.dispatch({ selection: { anchor: from, head: to }, userEvent: from === to ? "select" : undefined });

/** `isTried` says which cases to perform, by their number. */
export async function survey(actions: readonly Action[], notes: readonly string[], isTried: (nth: number) => boolean = () => true): Promise<Survey> {
  const result: Survey = { findings: [], performed: 0, changed: 0, events: new Map() };
  let made: string[] = [];
  const watch = EditorView.updateListener.of(({ transactions }) => {
    for (const tr of transactions) if (tr.docChanged) made.push(tr.annotation(Transaction.userEvent) ?? "");
  });
  const watched = [formExtension, htmlExtension, mathExtension, { name: "watched", version: "1.0.0", extensions: [history(), richCopy, watch] }];
  let nth = 0;
  const pause = pauses(10_000);
  for (const note of notes) {
    await pause();
    const open = () => mount(`${note}‸`, watched);
    let view = open();
    for (const place of placesIn(note)) {
      select(view, place);
      if (place.from === place.to && !caretCanRest(view)) continue;
      const before = read(view);
      const start = marked(view);
      for (const action of actions) {
        if (!isTried(nth++)) continue;
        result.performed += 1;
        made = [];
        let after = "";
        const report = (problem: string) => result.findings.push({ action: action.name, before: start, after, problem });
        try {
          // An action can leave the focus in the editor, where a cut with nothing
          // selected takes the line.
          view.contentDOM.blur();
          document.getSelection()?.removeAllRanges();
          select(view, place);
          action.run(view);
          parseWhole(view);
          after = marked(view);
          const names = result.events.get(action.name) ?? new Set<string>();
          for (const name of made) names.add(name);
          result.events.set(action.name, names);
          if (view.state.doc.toString() === note) continue;
          result.changed += 1;
          const reading = read(view);
          const problem = broken(action, before, reading, note, place);
          if (problem) report(problem);
          else if (view.state.selection.main.empty) {
            type(view, "v");
            const mistyped = brokenByTyping(reading, read(view));
            if (mistyped) report(mistyped);
          }
          while (undo(view));
          parseWhole(view);
          if (view.state.doc.toString() === note) continue;
          report(`undo: gives ${JSON.stringify(view.state.doc.toString())}`);
        } catch (error) {
          report(`threw: ${String(error)}`);
        }
        unmount(view);
        view = open();
      }
    }
    unmount(view);
  }
  return result;
}
