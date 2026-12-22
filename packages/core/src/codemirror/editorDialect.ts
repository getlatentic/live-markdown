import { ItemsInLists, type MarkdownConfig } from "@lezer/markdown";

/** How the editor reads markdown where it departs from CommonMark. Every
 *  test that builds its own editor parses with it too, so tests model the
 *  shipped editor.
 *
 *  - Setext headings are off: the rule that `---` or `===` under a line of
 *    text makes that text a heading rewrites the line ABOVE when you type
 *    `-` under a paragraph, and fights the "lone `-` is literal until a
 *    space" bullet rule. ATX `#` headings are unaffected.
 *  - Inside a list, an empty item of either kind, or an ordered item inside
 *    an ordered list, starts under paragraph text (`ItemsInLists`). Tab on
 *    an empty item gives `- one⏎  - `, which CommonMark won't let start an
 *    item under `one`; with setext headings off it would be text. This
 *    keeps the sub-list a list while you type it. */
export const editorDialect: readonly MarkdownConfig[] = [{ remove: ["SetextHeading"] }, ItemsInLists];
