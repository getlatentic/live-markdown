// @vitest-environment jsdom
// A key that takes a marker in a long ordered list numbers the items after
// it against one parse of the edited note, not one per item.
import { EditorState } from "@codemirror/state";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mount, press, unmount } from "../lineKeys/drive";

describe("numbering a long list after a key takes a marker", () => {
  afterEach(() => vi.restoreAllMocks());

  it("updates the state a bounded number of times, however long the list", () => {
    const items = Array.from({ length: 2000 }, (_, i) => `${i + 1}. item ${i}`);
    const view = mount(items.join("\n").replace("2. item 1", "2. ‸item 1"));
    const update = vi.spyOn(EditorState.prototype, "update");
    press(view, "Backspace");
    const updates = update.mock.calls.length;
    const lines = view.state.doc.toString().split("\n");
    unmount(view);
    expect(lines[1]).toBe("   item 1");
    expect(lines[2]).toBe("2. item 2");
    expect(lines[1999]).toBe("1999. item 1999");
    expect(updates).toBeLessThan(20);
  });
});
