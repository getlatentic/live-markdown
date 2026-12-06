// @vitest-environment jsdom
import { ParseContext } from "@codemirror/language";
import { afterEach, expect, it } from "vitest";

import { nextVisiblePosition } from "../interaction/visiblePosition";
import { tableField } from "../table/tableField";
import { destroyEditors, makeEditor } from "./editorTestHarness";

afterEach(destroyEditors);

type Work = (until: number | (() => boolean), upto?: number) => boolean;

/** Run `make` with every parse given under a second stopped after its first
 *  few characters, as the one a state is created with stops on a busy
 *  machine. The harness's own parse, given five seconds, runs in full. */
function withCreationParseCutShort<T>(make: () => T): T {
  const proto = ParseContext.prototype as unknown as { work: Work };
  const work = proto.work;
  proto.work = function (this: unknown, until, upto) {
    const short = typeof until === "number" && until < 1000;
    return work.call(this, short ? () => true : until, short ? 5 : upto);
  };
  try {
    return make();
  } finally {
    proto.work = work;
  }
}

it("hands fields the whole tree when the parse the state was created with stops short", () => {
  const doc = "para\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\ntail";
  const view = withCreationParseCutShort(() => makeEditor(doc, 0, [tableField]));
  // The caret steps over a table only if the table field has seen it.
  expect(nextVisiblePosition(view, doc.indexOf("| A"))).toBe(doc.indexOf("| 1 | 2 |") + "| 1 | 2 |".length + 1);
});
