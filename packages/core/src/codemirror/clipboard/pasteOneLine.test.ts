// @vitest-environment jsdom
/** One line pasted into text. A heading or an item from a web page, or copied
 *  here with its hidden marker, is known for what it is: its text joins the
 *  line. In plain text from another app the marker may be text. */
import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { expect, it } from "vitest";

import { excerpt } from "../inline/excerpt";
import { marked, mount, paste, type Pasted, unmount } from "../lineKeys/drive";
import { copiedFrom } from "./copiedFrom";

const MODULE = { name: "read-only", version: "1.0.0", extensions: [EditorState.readOnly.of(true)] };

function copied(source: string): Pasted {
  const view = mount(source);
  const { from, to } = view.state.selection.main;
  const copy = { text: excerpt(view.state, from, to), from: copiedFrom(view.state, from, to) };
  unmount(view);
  return copy;
}

function pasted(target: string, clip: Pasted, view: EditorView = mount(target)): string {
  paste(view, clip);
  const after = marked(view);
  unmount(view);
  return after;
}

const HEADING = copied("«# Other»");
const ITEM = copied("«- Other»");
const WEB_HEADING = { text: "Other", html: "<h1>Other</h1>" };
const WEB_ITEM = { text: "Other", html: "<ul><li>Other</li></ul>" };

it.each([
  ["a heading copied here", HEADING],
  ["an item copied here", ITEM],
  ["a task copied here", copied("«- [x] Other»")],
  ["a heading from a web page", WEB_HEADING],
  ["an item from a web page", WEB_ITEM],
])("%s joins the text it is pasted in", (_name, clip) => {
  expect(pasted("Hel‸lo", clip)).toBe("HelOther‸lo");
  expect(pasted("- it‸em", clip)).toBe("- itOther‸em");
  expect(pasted("> quo‸te", clip)).toBe("> quoOther‸te");
  expect(pasted("# Hea‸ding", clip)).toBe("# HeaOther‸ding");
  expect(pasted("a «big» day", clip)).toBe("a Other‸ day");
});

it.each([
  ["a heading on an empty line", "‸", HEADING, "# Other‸"],
  ["a heading at the start of a line", "‸word", HEADING, "# Other‸word"],
  ["a heading in code", "```\nco‸de\n```", HEADING, "```\nco# Other‸de\n```"],
  ["an item in a quote with no text", "> ‸", ITEM, "> - Other‸"],
  ["a heading as plain text", "see ‸", { text: "# 1 priority" }, "see # 1 priority‸"],
  ["text copied behind its marker", "see ‸", copied("see «# 1 priority»"), "see # 1 priority‸"],
  ["a web page's text that starts with a sign", "see ‸", { text: "# 1", html: "<p># 1</p>" }, "see \\# 1‸"],
  ["a year copied as a line", "It was ‸", copied("«1984. A year»"), "It was 1984. A year‸"],
])("%s keeps its marker", (_name, target, clip, after) => {
  expect(pasted(target, clip)).toBe(after);
});

it("changes nothing in an editor that cannot be written in", () => {
  expect(pasted("Hel‸lo", WEB_HEADING, mount("Hel‸lo", [MODULE]))).toBe("Hel‸lo");
  expect(pasted("Hel‸lo", HEADING, mount("Hel‸lo", [MODULE]))).toBe("Hel‸lo");
});
