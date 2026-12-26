/**
 * Rich paste (#134): clipboard HTML converts to Markdown at the caret, so a
 * paste from Google Docs / Word / the web keeps headings, emphasis, lists,
 * links, and tables instead of flattening to plain text.
 *
 * Precedence contract:
 *   - image files on the clipboard belong to imageInsertHandlers — skipped;
 *   - Compose's own copies carry {@link COMPOSE_CLIPBOARD_ATTR} — skipped, so
 *     the native path pastes the lossless text/plain markdown;
 *   - Mod-Shift-v pastes verbatim plain text (the escape hatch).
 */

import { EditorView, keymap } from "@codemirror/view";
import type { EditorState, Extension, TransactionSpec } from "@codemirror/state";

import { excerpt } from "../inline/excerpt";
import { AS_MARKDOWN, COPIED_FROM, IN_PLACE } from "./copiedFrom";
import { grabbedText } from "./grabbedText";
import { lastCut, undoneCut } from "./lastCut";
import { htmlToMarkdown, isComposeClipboardHtml } from "./htmlToMarkdown";
import { pasteBesideBlock, pasteCopied, pasteText } from "./pasteCopied";

function dispatchPaste(view: EditorView, spec: TransactionSpec | null): boolean {
  if (spec) view.dispatch({ ...spec, scrollIntoView: true });
  return spec !== null;
}

/** Puts back what was cut last; null for any other text. */
function pasteBack(state: EditorState, text: string): TransactionSpec | null {
  const back = undoneCut(state, text);
  return back && { ...back, userEvent: IN_PLACE };
}

/** What is selected already stays as it is; null for any other text. */
function pasteOverItself(state: EditorState, text: string): TransactionSpec | null {
  const { main } = state.selection;
  const isSame = !main.empty && excerpt(state, main.from, main.to) === text;
  return isSame ? { selection: { anchor: main.to } } : null;
}

const pasteHandler = EditorView.domEventHandlers({
  paste(event, view) {
    if (event.defaultPrevented || view.state.readOnly) return false;
    const data = event.clipboardData;
    if (!data) return false;
    // Image bytes → the image pipeline, not text conversion.
    if (data.files.length > 0) return false;
    const html = data.getData("text/html");
    const markdown = html && !isComposeClipboardHtml(html) ? htmlToMarkdown(html) : "";
    if (!markdown) {
      const text = data.getData("text/plain").replace(/\r\n?/g, "\n");
      const { state } = view;
      const spec = pasteBack(state, text) ?? pasteOverItself(state, text) ?? pasteCopied(state, text, data.getData(COPIED_FROM));
      if (!dispatchPaste(view, spec ?? pasteBesideBlock(state, text))) return false;
      event.preventDefault();
      return true;
    }
    event.preventDefault();
    dispatchPaste(view, pasteText(view.state, markdown, AS_MARKDOWN));
    return true;
  },
});

const verbatimPasteKeymap = keymap.of([
  {
    key: "Mod-Shift-v",
    run: (view) => {
      // Async clipboard read — allowed here because it rides a user gesture.
      // A denial (or an empty clipboard) quietly does nothing rather than
      // erroring into the document.
      void navigator.clipboard
        .readText()
        .then((text) => {
          if (text) dispatchPaste(view, pasteText(view.state, text, "input.paste.verbatim"));
        })
        .catch(() => {});
      return true;
    },
  },
]);

/** The paste half of clipboard interop; compose after imageInsertHandlers. */
export const markdownPaste: Extension = [lastCut, grabbedText, pasteHandler, verbatimPasteKeymap];
