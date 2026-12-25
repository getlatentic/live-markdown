/**
 * @browser: a heading in a list item, edited as a reader does: the arrow
 * brings the caret to its text, a key is pressed, and text is typed.
 */

import { userEvent } from "@vitest/browser/context";
import { describe, expect, it } from "vitest";

import { mount, unmount } from "./drive";

const settled = () => new Promise((resolve) => setTimeout(resolve, 100));

async function after(before: string, keys: string): Promise<string> {
  const view = mount(before);
  try {
    view.focus();
    for (const key of keys.split(" ")) {
      await userEvent.keyboard(key);
      await settled();
    }
    return view.state.doc.toString();
  } finally {
    unmount(view);
  }
}

describe("a heading in a list item", () => {
  it.each([
    ["Backspace takes the hashes", "x‸\n- ## Head", "{ArrowRight} {Backspace} Z", "x\n- ZHead"],
    ["a second Backspace takes the item's marker", "x‸\n- ## Head", "{ArrowRight} {Backspace} {Backspace} Z", "x\nZHead"],
    ["Delete joins the text alone", "x‸\n- ## Head", "{Delete} Z", "xZHead"],
    ["Enter moves it down whole", "- one‸\n- ## Head", "{ArrowRight} {Enter} Z", "- one\n- \n- ## ZHead"],
  ])("%s", async (_name, before, keys, expected) => {
    expect(await after(before, keys)).toBe(expected);
  });
});
