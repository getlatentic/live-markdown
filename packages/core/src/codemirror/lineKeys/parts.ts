/**
 * The line-key table checked in parts, for test files that run beside each
 * other. A part explores its own keys and compares them with their rows in
 * the recorded files. Each key is in one part (`parts.test.ts`), so the parts
 * hold together where the table does. What a rule leads to is a state
 * Backspace is pressed in: those are read from the files, and Backspace's
 * own part checks that they are the editor's.
 */
import { beforeAll, describe, expect, it } from "vitest";

import { checkLineKeys, type LineKeyReport } from "./check";
import type { Host } from "./explore";
import type { CaretAt } from "./lineKind";
import { stateId, table, tlaKey, tlaRecords, tlaStates, uncovered, type State } from "./model";

/** What `record.test.ts` wrote of the editor, or of it with a host's modules. */
export interface Recorded {
  table: string;
  tla: string;
  /** Rows of the places no rule starts from; empty where there are none. */
  uncovered: string;
}

/** The keys of the editor's table, in parts that take about as long. */
export const PARTS: readonly (readonly string[])[] = [
  ["Backspace"],
  ["Enter", "Delete", "ArrowLeft", "ArrowRight", "Word-Backspace", "Word-Delete"],
  ["Tab", "Shift-Tab", "Bold", "Italic", "Code", "Line-Backspace", "Line-Delete", "Heading 1", "Heading 2", "Heading 3", "Numbered list", "Bullet list", "Quote"],
  ['type "# "', 'type "## "', 'type "- "', 'type "1. "'],
  ['type "- [ ] "', 'type "> "', 'type "```"', 'paste "pasted"', 'paste "one\\ntwo"', 'paste "<b>bold</b> text"', 'paste "<ul><li>one</li><li>two</li></ul>"'],
];

/** The keys of the host example's table, in parts. */
export const HOST_PARTS: readonly (readonly string[])[] = [["Backspace"], ["Enter"], ["Tab", "Shift-Tab", "Delete"]];

const rowsOf = (file: string): string[] => file.split("\n").filter((row) => row !== "");

/** The rows of `file` for `keys`, whose name each row starts with. */
const rowsFor = (file: string, keys: readonly string[]): string[] => rowsOf(file).filter((row) => keys.includes(row.slice(0, row.indexOf("\t"))));

/** The lines of the set `name` in the TLA+ module. */
function setOf(tla: string, name: string): string[] {
  const [, body] = tla.split(`${name} == {\n`);
  return body.slice(0, body.indexOf("\n}")).split("\n").map((line) => line.trim().replace(/,$/, ""));
}

/** The states Backspace is pressed in, as the table has them. */
function statesIn(file: string): State[] {
  return rowsFor(file, ["Backspace"]).map((row) => {
    const [, state] = row.split("\t");
    const [, above, line, at, span, loose] = /^([^/]*)\/([^@]*)@(\S+?)(?: (?!loose$)(.*?))?( loose)?$/.exec(state)!;
    return { above, line, at: at as CaretAt, span, loose: loose !== undefined };
  });
}

/** `states` in the order the TLA+ module has them. */
function modelStates(states: readonly State[], tla: string): State[] {
  const byId = new Map(states.filter((state) => !state.loose).map((state) => [stateId(state), state]));
  return setOf(tla, "States").map((id) => byId.get(id)!);
}

export function holdsForKeys(keys: readonly string[], recorded: Recorded, host: Host = { modules: [], lines: [] }): void {
  describe(`the line keys ${keys.join(", ")}`, () => {
    const states = statesIn(recorded.table);
    let report: LineKeyReport;

    beforeAll(async () => {
      report = await checkLineKeys({ ...host, keys });
    }, 1_800_000);

    it("do what the table says", () => {
      expect(rowsFor(table(report.rules), keys)).toEqual(rowsFor(recorded.table, keys));
    });

    it("are the machine the TLA+ model checks", () => {
      const own = keys.map(tlaKey);
      const records = setOf(recorded.tla, "Rules").filter((record) => own.some((key) => record.startsWith(key)));
      expect(tlaRecords(report.rules, modelStates(states, recorded.tla))).toEqual(records);
    });

    it.runIf(keys.includes("Backspace"))("start from the states the other parts read", () => {
      const found = report.rules.filter((rule) => rule.key === "Backspace").map(({ above, line, at, span, loose }) => ({ above, line, at, span, loose }));
      const named = (all: readonly State[]) => all.map((state) => JSON.stringify([state.above, state.line, state.at, state.span ?? "", state.loose])).sort();
      expect(named(states)).toEqual(named(found));
      expect(setOf(recorded.tla, "States")).toEqual(tlaStates(report.rules));
    });

    it("leave the caret only where the table has rules, apart from the known places", () => {
      expect(uncovered(report.rules, states)).toEqual(rowsFor(recorded.uncovered, keys));
    });

    it("hold every check on the table (`check.ts`)", () => {
      expect(report.failures).toEqual({});
    });
  });
}
