// @vitest-environment jsdom
import { expect, it } from "vitest";

import { marked, mount, paste, press, type, unmount } from "../lineKeys/drive";
import type { EditorView } from "@codemirror/view";

function after(before: string, act: (view: EditorView) => void): string {
  const view = mount(before);
  act(view);
  const text = marked(view);
  unmount(view);
  return text;
}
const typed = (text: string) => (view: EditorView) => { for (const letter of text) type(view, letter); };

it("a fence typed in a code block is code, and the block's own fences grow", () => {
  expect(after("```js\na\n‸\n```\n\nb", typed("```"))).toBe("````js\na\n```‸\n````\n\nb");
  expect(after("> ~~~\n> a\n> ‸\n> ~~~\n\nb", typed("~~~"))).toBe("> ~~~~\n> a\n> ~~~‸\n> ~~~~\n\nb");
});

it("so are a pasted one and one that a deletion leaves", () => {
  expect(after("```\na‸\n```\n\nb", (view) => paste(view, { text: "\n````\nc" }))).toBe("`````\na\n````\nc‸\n`````\n\nb");
  expect(after("```\n```x‸\n```\n\nb", (view) => void press(view, "Backspace"))).toBe("````\n```‸\n````\n\nb");
  expect(after("```\n```«x\ny\n```\n\nc»d", (view) => void press(view, "Backspace"))).toBe("````\n```‸\n````\nd");
  expect(after("```\na‸```\n```\n\nb", (view) => void press(view, "Enter"))).toBe("````\na\n‸```\n````\n\nb");
});

it("a run that cannot close the block leaves its fences", () => {
  expect(after("```\n``‸\n```", typed("x"))).toBe("```\n``x‸\n```");
  expect(after("```\n~~‸\n```", typed("~"))).toBe("```\n~~~‸\n```");
});
