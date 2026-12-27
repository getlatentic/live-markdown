// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { cut } from "../actions/perform";
import { richCopy } from "../clipboard/copyRich";
import { marked, mount, paste, press, type, unmount } from "../lineKeys/drive";

/** What `act` makes of `note`. */
function made(note: string, act: (view: ReturnType<typeof mount>) => void): string {
  const view = mount(note, [{ name: "copy", version: "1.0.0", extensions: [richCopy] }]);
  try {
    act(view);
    return marked(view);
  } finally {
    unmount(view);
  }
}

const click = (at: number) => (view: ReturnType<typeof mount>) => view.dispatch({ selection: { anchor: at }, userEvent: "select.pointer" });

describe("the hidden hashes a heading ends in", () => {
  it("are behind a caret sent to the end of the line", () => {
    expect(made("‸# ab #\nc", click(6))).toBe("# ab‸ #\nc");
    expect(made("# ab #\n- # ab ##‸", click(16))).toBe("# ab #\n- # ab‸ ##");
  });

  it("stay hidden when a letter is typed after a click there", () => {
    expect(made("‸# ab #\nc", (view) => { click(6)(view); type(view, "Z"); })).toBe("# abZ‸ #\nc");
  });

  it.each([
    ["ArrowRight", "# ab‸ #\nc", "# ab #\n‸c"],
    ["ArrowLeft", "# ab #\n‸c", "# ab‸ #\nc"],
    ["ArrowLeft", "# ab‸ #\nc", "# a‸b #\nc"],
    ["ArrowRight", "# a‸b #\nc", "# ab‸ #\nc"],
    ["ArrowRight", "c\n# ab‸ #", "c\n# ab‸ #"],
    ["ArrowLeft", "- # ab #\n- ‸c", "- # ab‸ #\n- c"],
  ])("are passed in one press of %s: %s", (key, before, after) => {
    expect(made(before, (view) => press(view, key))).toBe(after);
  });

  it("are text once a letter follows the hash just typed", () => {
    expect(made("# ab ‸", (view) => { type(view, "#"); type(view, "t"); })).toBe("# ab #t‸");
  });

  it("stay hidden when a cut is pasted back and a letter follows", () => {
    expect(made("# «ab #»\nc", (view) => { paste(view, cut(view)); type(view, "Z"); })).toBe("# abZ‸ #\nc");
  });
});
