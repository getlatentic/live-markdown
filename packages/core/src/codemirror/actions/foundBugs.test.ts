// @vitest-environment jsdom
/** Edits that `everyAction` and `generatedNotes` found broken, each with what it is to give. */
import { afterEach, expect, it } from "vitest";
import type { EditorView } from "@codemirror/view";

import { richCopy } from "../clipboard/copyRich";
import { mathExtension } from "../extensions";
import { marked, mount, unmount } from "../lineKeys/drive";
import { ACTIONS } from "./actions";

let view: EditorView | null = null;
afterEach(() => {
  if (view) unmount(view);
  view = null;
});

it.each([
  ["toggleOrderedList", "1. ‸a\n2. b\n3. c", "‸a\n1. b\n2. c"],
  ["toggleOrderedList", "a\n«\nb\n»\nc", "a\n«\n1. b\n»\nc"],
  ["toggleOrderedList", "> 1. «a\n>    - b»", "> 1. «a\n>    1. b»"],
  ["toggleBulletList", "a\n\n‸\n\nb", "a\n\n- ‸\n\nb"],
  ["toggleBulletList", "a\n‸\nb", "a\n\n- ‸\n\nb"],
  ["toggleBulletList", "---‸\n\na", "---‸\n\na"],
  ["toggleBulletList", "**a\nb‸** c", "**a**\n- **b‸** c"],
  ["toggleBold", "«---\n»\na", "«---\n»\na"],
  ["insertTable", "**a‸\nb** c", "**a**\n\n| «Header» | Header |\n| --- | --- |\n| Cell | Cell |\n\n**b** c"],
  ["toggleCodeBlock", "‸| a | b |\n| - | - |\n| c | d |", "```\n‸| a | b |\n| - | - |\n| c | d |\n```"],
  ["paste bold", "a **b‸ c** d", "a **bX‸ c** d"],
  ["paste bold", "`a‸b` c", "`a**X**‸b` c"],
  ["paste bold", "«**a** b\n»\nc d", "**X‸**\n\nc d"],
  ["paste two lines", "a **b‸ c** d", "a **bX\nX‸ c** d"],
  ["paste two lines", "# a **b‸**", "# a **b**X\nX‸"],
  ["paste two lines", "`a‸b` c", "`aX\nX‸b` c"],
  ["paste a page's list", "**a‸\nb** c", "**a**X\n- X‸\n\n**b** c"],
  ["paste a page's list", "```\na‸\n```", "```\na- X\n- X‸\n```"],
  ["copy, and paste over it", "`«a»` b", "`a‸` b"],
  ["copy, and paste over it", "[«a»](U)", "[a‸](U)"],
  ["drop at the start", "**a** «b\n\nc» d", "b\n\nc‸**a**  d"],
  ["drop at the start", "- a\n- «b\n\nc d»", "- «b\n\nc d»a\n\n- "],
  ["drop at the end", "1. «a\n2. b»\n\nc d", "1. \n\nc d«a\n1. b»"],
  ["a letter from an input method", "**a «b** c» d", "**a X‸** d"],
  ["a letter from an input method", "«# a\n»# b", "# X‸\n# b"],
  ["a letter from an input method", "a\n\n‸\n| c | d |\n| - | - |\n| e | f |", "a\n\nX‸\n\n| c | d |\n| - | - |\n| e | f |"],
  ["a letter", "«> a\n»> b", "> X‸\n> b"],
  ["a letter", "«a b\n\n»# c", "X‸\n\n# c"],
  ["a letter", "a «b\n\n1. c»\n2. d", "a X‸\n1. d"],
  ["a letter", "a\n\n‸\n| c | d |\n| - | - |\n| e | f |", "a\n\nX‸\n\n| c | d |\n| - | - |\n| e | f |"],
  ["a letter", "---‸\n\na", "---\nX‸\n\na"],
  ["cut", "a b\n«\n1. c\n»2. d", "a b\n‸1. d"],
  ["Enter", "**a‸\nb** c", "**a**\n‸\n**b** c"],
  ["Enter", "- **a‸\n  b**\n- c", "- **a**\n- ‸\n  **b**\n- c"],
  ["Enter", "«- [ ] a\n\n»# b", "- [ ] \n- [ ] ‸\n\n# b"],
  ["Shift-Enter", "**a‸\nb** c", "**a**\n‸\n**b** c"],
  ["Mod-Enter", "**‸a\nb** c", "**a**\n‸\n**b** c"],
  ["Ctrl-o", "- # «a»\n- b", "- # ‸\n- \n- b"],
  // An empty item right under text is text itself, or makes the line a heading.
  ["Backspace", "- ‸a\n- \n- b", "‸a\n\n- \n- b"],
  ["Backspace", "> 1. ‸a\n> 2. \n> 3. b", "> ‸a\n>\n> 1. \n> 2. b"],
  ["Cmd-Backspace", "- ‸a\n- ", "‸a\n\n- "],
  ["toggleBulletList", "- a‸\n- \n- b", "a‸\n\n- \n- b"],
  ["Shift-Enter", "- ‸a\n- ", "- \n‸a\n\n- "],
  ["a letter", "- a\n\nb\n‸\n- ", "- a\n\nb\nX‸\n\n- "],
  ["a letter", "«1. \n»2. a", "1. X‸\n2. a"],
  ["a letter", "a\n«\n»- ", "a\nX‸\n\n- "],
  ["cut", "a\n«\n»- ", "a\n‸\n- "],
  ["paste a word", "a\n«\n»- ", "a\nX‸\n\n- "],
  ["a letter", "- a\n‸\n- ", "- a\nX‸\n- "],
  ["a letter", "1. a\n‸\n2. b", "1. a\nX‸\n2. b"],
  ["paste an item", "- a\n‸\n- ", "- a\n- X‸\n- "],
  ["paste an item", "a\n‸\n- ", "a\n- X‸\n- "],
  ["paste an item", "a\n‸\n| b |\n| - |", "a\n- X‸\n\n| b |\n| - |"],
  ["paste a page's list", "a\n‸\n| b |\n| - |", "a\n- X\n- X‸\n\n| b |\n| - |"],
  ["paste bold", "‸$$\na\n$$", "**X**‸\n$$\na\n$$"],
  ["paste a word", "- a\n\n  ‸---", "- a\n\n  X‸\n\n    ---"],
  ["paste bold", "a\n‸\n- ", "a\n**X**‸\n\n- "],
  ["paste bold", "a\n‸\n2. b", "a\n**X**‸\n\n2. b"],
  ["paste two lines", "a\n‸\n- ", "a\nX\nX‸\n\n- "],
  ["toggleBlockquote", "> a\n> ‸\n> b", "> a\n>\n‸\n> b"],
  ["Backspace", "a\n- b‸\n- c", "a\n\n- ‸\n- c"],
  ["Backspace", "a\n1. b‸\n2. c", "a\n\n1. ‸\n2. c"],
  ["Backspace", "a\n- bc‸", "a\n- b‸"],
  ["a letter", "| a |\n| - |\n‸\n| b |\n| - |", "| a |\n| - |\n\nX‸\n\n| b |\n| - |"],
  ["drop at the end", "a\n- «b»\n- c", "a\n\n- \n- c«b»"],
  ["#, then a letter", "a\n\n‸| b |\n| - |", "a\n\n#X‸\n\n| b |\n| - |"],
  ["Shift-Enter", "a\n- «b\n- c»", "a\n\n- \n‸"],
  ["Shift-Enter", "above\n- ‸item", "above\n\n- \n‸item"],
  ["Shift-Enter", "> above\n> - ‸item\n> below", "> above\n>\n> - \n>   ‸item\n> below"],
  ["Backspace", "text\n1. «b»\n2. c", "text\n\n1. ‸\n2. c"],
  ["Backspace", "text\n1. «b\n2. c»\n3. d", "text\n\n1. ‸\n2. d"],
  ["Backspace", "- text\n  - «b»\n  - c", "- text\n  - ‸\n  - c"],
  ["Shift-Tab", "- a\n  - ‸", "- a\n- ‸"],
  ["Delete", "> text\n> 1. «b»\n> 2. c", "> text\n>\n> 1. ‸\n> 2. c"],
  ["Backspace", "- a‸\nb\n- \n- c", "- ‸\nb\n\n- \n- c"],
  // A marker alone on its line goes with the text typed over it.
  ["a letter", "«-»", "X‸"],
  ["a letter", "- a\n«-»", "- a\nX‸"],
  ["a letter", "> «1.»", "> X‸"],
  ["paste a word", "«*»", "X‸"],
  ["a letter", "«- »", "- X‸"],
  // The lines of an empty item are its own, not its list's.
  ["Alt-Shift-ArrowDown", "- a\n- ‸\n- b", "- a\n- \n- ‸\n- b"],
  ["Alt-Shift-ArrowUp", "1. ‸\n2. a", "1. ‸\n2. \n3. a"],
  ["Alt-ArrowDown", "- ‸\n- a\n- b", "- a\n- ‸\n- b"],
  ["Alt-ArrowUp", "- a\n- ‸\n- b", "- ‸\n- a\n- b"],
  ["Alt-ArrowDown", "> - ‸\n> - a", "> - a\n> - ‸"],
  // At a line across the page.
  ["Backspace", "---\n‸a", "---‸\na"],
  ["Backspace", "---\n# ‸a", "---‸\n# a"],
  ["Backspace", "a\n\n---‸", "a\n\n‸"],
  ["Backspace", "a\n‸---", "a‸\n---"],
  ["Delete", "a\n\n‸---\nb", "a\n\n‸\nb"],
  ["Delete", "---‸\na", "---\n‸a"],
  ["Delete", "a‸\n---", "a\n‸---"],
  // At a formula, whose fences stay on lines of their own.
  ["Backspace", "a\n‸$$\nb\n$$", "a‸\n$$\nb\n$$"],
  ["Backspace", "a\n\n‸$$\nb\n$$", "a\n‸$$\nb\n$$"],
  ["Delete", "$$\nb\n$$‸\nc", "$$\nb\n$$\n‸c"],
  ["Delete", "$$\nb\n$$‸\n\nc", "$$\nb\n$$‸\nc"],
  ["Cmd-Backspace", "---\n‸a", "---‸\na"],
  ["Alt-ArrowDown", "‸a\n\n---\nb", "‸a\n\n---\nb"],
  ["Alt-ArrowDown", "«a\n\n---\n»b", "b\n\n«a\n\n---»"],
  ["drop at the start", "---\n\n«a»", "«a»\n\n---\n\n"],
  ["-, then a letter", "a\n\n‸---", "a\n\n-X‸\n\n---"],
  ["a letter", "‸---", "X‸\n\n---"],
  ["Ctrl-o", "- «a»\n\n  ---", "- ‸\n  ---\n- "],
  // What is under an edit reads as it did.
  ["Enter", "- «a»\n\n  b", "- \n  b\n- ‸"],
  ["cut", "10. «a»\n\n    b", "10. ‸\n    b"],
  ["Backspace", "10. a‸\n\n    ```\n    b\n    ```", "10. ‸\n    ```\n    b\n    ```"],
  ["Mod-Shift-k", "10. ‸a\n\n    ```\n    b\n    ```", "‸\n```\nb\n```"],
  ["toggleCodeBlock", "10. ‸a\n\n    b", "```\n‸10. a\n```\n\nb"],
  ["insertTable", "10. ‸a\n\n    b", "10. a\n\n    | «Header» | Header |\n    | --- | --- |\n    | Cell | Cell |\n\n    b"],
  ["paste a page's list", "a\n«\nb\n»```\nc\n```", "a\n- X\n- X‸\n```\nc\n```"],
  ["toggleTaskList", "‸a\n\n    b", "- [ ] ‸a\n\n      b"],
  ["toggleBulletList", "- [x]     a‸\n\n      code", "a‸\n\n    code"],
  ["Ctrl-t", "> a\n>\n>     ‸b", "> a\n>\n>     ‸b"],
  ["Enter", "- «a\n\n  - b\n\n    - c»\n\n      d", "- \n  d\n- ‸"],
  ["Backspace", "- «a\n\n  10. b»\n\n      c", "- ‸\n  c"],
  // Text goes behind the indent that places its line, and into the item around it.
  ["a letter", "- a\n\n‸    b", "- a\n\n    X‸b"],
  ["a letter", "‸    b", "    X‸b"],
  ["a letter", "- a\n  - b\n    - c\n\n‸      d", "- a\n  - b\n    - c\n\n      X‸d"],
  ["a letter", "- a\n\n‸\n  b", "- a\n\n  X‸\n  b"],
  // An input method finds the note as typing would leave it.
  ["a letter from an input method", "- a\n\n  <div>\n  «b»\n  </div>\n\n  c", "- a\n\n  <div>\n  X‸\n  </div>\n\n  c"],
  ["a letter from an input method", "- «a»\n\n  b", "- X‸\n\n  b"],
  ["a letter from an input method", "> - a\n«>\n»>   - b\n>\n>     c", "> - a\n>X‸\n>   - b\n>\n>     c"],
  ["a letter from an input method", "- a\n  - b\n\n«c»\n\n  d", "- a\n  - b\n\nX‸\n\n  d"],
  // A cut up to the start of a line leaves no marker in the text.
  ["cut", "- a«a\n»- b", "- a‸b"],
  ["cut", "text«s\n»1. c", "text‸c"],
  ["cut", "- a«b\n»\nc", "- a‸\n\nc"],
  ["Enter", "- a«b\n\n»| c |\n| - |", "- a\n- ‸\n\n| c |\n| - |"],
  ["Ctrl-o", "> - [ ] «a\n»\n    b", "> - [ ] ‸\n> - [ ] \n\n    b"],
  ["paste a page's list", "    a«\n»\nb", "    a- X\n    - X‸\n\nb"],
  // A formula goes whole.
  ["cut", "«a\n\n$$\nb»\n$$\n\nc", "‸\n\nc"],
  ["cut", "a\n\n$$\nb«\n$$\n\nc» d", "a\n\n‸ d"],
  ["Shift-Enter", "- «a\n\n  $$\n  b»\n  $$\n\n  c", "- ‸\n  c"],
  ["paste two lines", "- ‸```\n  b\n  ```", "- ```\n  X\n  X‸b\n  ```"],
  // Neither do the brackets of an address, a heading's hashes or a backslash show.
  ["Enter", "- x <http://a‸b.c> y", "- x <http://a>\n- ‸b.c y"],
  ["Shift-Enter", "x <http://a‸b.c> y", "x http://a\n‸b.c y"],
  ["cut", "x <http://a«b.c> y»", "x <http://a‸>"],
  ["Backspace", "x <a@b‸> y", "x a@‸ y"],
  ["toggleHeading1", "a ##‸", "# a \\##‸"],
  ["toggleHeading1", "# a‸ ##", "a‸"],
  ["toggleInlineCode", "a «b\\*c» d", "a `«b*c»` d"],
  // A cell is taken once.
  ["cut", "- | a«b | c» |\n  | - | - |", "- | a‸ |\n  | - | - |"],
  // An empty line keeps code apart from text put right above it.
  ["a letter", "> - [ ] a\n‸\n    c", "> - [ ] a\nX‸\n\n    c"],
  ["a letter", "> - a\n>\n>‸\n>       b", "> - a\n>\n>   X‸\n>\n>       b"],
  ["Shift-Enter", "- [ ] a\n«\n»b\n\n    c", "- [ ] a\n\n‸b\n\n    c"],
  // Code taken into an item is indented for the innermost one.
  ["cut", "10. 10. a\n«\n```\nb\n»```\n\n    c", "10. 10. a\n‸\n\n            c"],
  // Indented code typed over is code still.
  ["a letter", ">     a\n«>     b\n»>     c", ">     a\n>     X‸c"],
  ["cut", "«    b\n»    c", "    ‸c"],
  ["a letter", "‸10.     d", "10.     X‸d"],
  // The new line of a selection that ends at a marked line takes no marker in.
  ["Enter", "- > a«\n»  > b", "- > a\n  > ‸\n  > b"],
  ["Enter", "> - a«b\n»>\n>   c", "> - a\n> - ‸\n>   c"],
  ["Ctrl-o", "> a\n«> b\n\n»c", "> a\n>‸\n> \n\nc"],
  ["cut", "a\n«b\n\n10. c\n»    ```\n    d\n    ```", "a\n‸\n10. ```\n    d\n    ```"],
  ["a letter from an input method", "a\n«```\nb\n```\n\n10. c\n    ```\n»    d\n    ```", "a\nX‸\n\n10. ```\n    d\n    ```"],
  // Nor does what is dropped.
  ["drop at the end", "- > «a\n  >\n»  > b", "  > b«a\n>\n> »"],
  ["drop at the start", "10. > a«\n    >\n»    > b", "\n\n10. > ‸ab"],
  ["drop at the start", "a\n- «b\n\n»  ```\n  c\n  ```", "«- b\n\n»a\n\n- \n  ```\n  c\n  ```"],
  // Only the code right under it is moved for it.
  ["Shift-Enter", "- «a\n»  ```\n  b\n  ```\n\n      c", "- ‸\n  ```\n  b\n  ```\n\n      c"],
  ["paste a page's list", "> a‸\n>\n>     b\n\n    c", "> aX\n> - X‸\n>\n>       b\n\n    c"],
  // A paragraph that stands apart stays in its item when what is above it goes.
  ["cut", "- - [ ] a\n\n  «b»\n\n    c", "- - [ ] a\n\n  ‸\n\n  c"],
  ["paste bold", "- - [ ] a\n‸\n  b\n\n    c", "- - [ ] a\n**X**‸\n  b\n\n  c"],
  // An item left under text is an item still, whatever its number.
  ["cut", "«10. a\n»\n    b\n10. c", "‸\nb\n\n10. c"],
  ["Enter", "> a\n> - «b\n>\n»> ```\n> c\n> ```", "> a\n>\n> ‸\n> ```\n> c\n> ```"],
  ["Enter", "- [ ] «a\n\n»- > b", "- [ ] \n- [ ] ‸\n- > b"],
  // A quote in an item keeps its marks where they are read.
  ["drop at the start", "10. > a\n«    > b\n»\nc", "10. > «b\n    > »a\n\nc"],
  ["toggleBulletList", "10. > a\n    >\n    > b\n    >‸\n    >     c", "10. > a\n    >\n    > b\n    >\n    >- ‸\n    >       c"],
  ["paste a page's list", "> a«\n>\n»>     b\n>\n>     c", "> aX\n> - X‸\n>\n>       b\n>\n>       c"],
  // Bold keeps its markers where the line it starts on goes.
  ["cut", "«- **a\n»  b**\n- c", "‸  **b**\n- c"],
  // Signs that are text stay text, and those of a cell, an address, a heading
  // and a table stay what they are.
  ["toggleInlineCode", "| h | i |\n| - | - |\n| «x \\| y» | e |", "| h | i |\n| - | - |\n| `«x \\| y»` | e |"],
  ["toggleInlineCode", "«`# a`»", "«\\# a»"],
  ["toggleInlineCode", "«`1. a`»", "«1\\. a»"],
  ["toggleInlineCode", "`&amp; <b>‸`", "\\&amp; \\<b>‸"],
  ["toggleInlineCode", "- `[ ] a‸`", "- \\[ ] a‸"],
  ["cut", "x <my_app:y> «z» w", "x <my_app:y> ‸ w"],
  ["Shift-Enter", "- f(‸)\n- g", "- f(\n‸)\n- g"],
  ["Backspace", "ab«c\n»# d #", "ab‸d"],
  ["cut", "ab«c\n»- # d #", "ab‸d"],
  ["toggleBulletList", "a‸\n| d |\n| - |", "- a‸\n\n| d |\n| - |"],
  ["toggleBlockquote", "a‸\n| d |\n| - |", "> a‸\n\n| d |\n| - |"],
  ["toggleBulletList", "1. a‸\n   | d |\n   | - |", "- a‸\n  | d |\n  | - |"],
  ["cut", "«1. a\n»\n   b\n2. c", "‸\n   b\n1. c"],
  ["Enter", "- «a\n- b\n  | c» |\n  | - |", "- «a\n- b\n  | c» |\n  | - |"],
  ["toggleBulletList", "«a\nb»\n| d |\n| - |", "- «a\n- b»\n\n| d |\n| - |"],
  ["paste a page's list", "> a\n>\n>     b«\n>\n»> c", "> a\n>\n>     b- X\n>     - X‸\n>\n> c"],
])("%s: %s", (name, before, after) => {
  view = mount(before, [mathExtension, { name: "copies", version: "1.0.0", extensions: [richCopy] }]);
  if (!view.state.selection.main.empty) view.dispatch({ selection: view.state.selection });
  ACTIONS.find((action) => action.name === name)!.run(view);
  expect(marked(view)).toBe(after);
});
