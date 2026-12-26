/** The keys as WebKit sends them. */
import { userEvent } from "@vitest/browser/context";
import type { EditorView } from "@codemirror/view";
import { afterEach, expect, it } from "vitest";

import { MAC, marked, mount, unmount } from "../lineKeys/drive";

let view: EditorView | null = null;

function drop(): void {
  if (view) unmount(view);
  view = null;
}

afterEach(drop);

async function pressed(before: string, keys: string): Promise<string> {
  view = mount(before);
  view.focus();
  await userEvent.keyboard(keys);
  return marked(view);
}

const MOD = MAC ? "Meta" : "Control";

it.each([
  ["{Shift>}{Backspace}{/Shift}", "a **b**‸ c", "a ‸ c"],
  ["{Alt>}{ArrowDown}{/Alt}", "1. a‸\n   - k\n2. b", "1. b\n2. a‸\n   - k"],
  ["{Alt>}{ArrowUp}{/Alt}", "- a\n- b‸", "- b‸\n- a"],
  ["{Shift>}{Alt>}{ArrowDown}{/Alt}{/Shift}", "1. a‸\n2. b", "1. a\n2. a‸\n3. b"],
  [`{${MOD}>}{Enter}{/${MOD}}`, "- a‸b\n- c", "- ab\n- ‸\n- c"],
  [`{${MOD}>}]{/${MOD}}`, "- a\n- b‸", "- a\n  - b‸"],
])("%s", async (keys, before, after) => {
  expect(await pressed(before, keys)).toBe(after);
});

it.runIf(MAC)("Ctrl+H, Ctrl+D and Ctrl+O", async () => {
  expect(await pressed("a **b**‸ c", "{Control>}h{/Control}")).toBe("a ‸ c");
  drop();
  expect(await pressed("a ‸**b** c", "{Control>}d{/Control}")).toBe("a ‸ c");
  drop();
  expect(await pressed("1. a‸b", "{Control>}o{/Control}")).toBe("1. a‸\n2. b");
});
