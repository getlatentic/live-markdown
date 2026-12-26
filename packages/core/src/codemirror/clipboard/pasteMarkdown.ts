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
import { type Extension } from "@codemirror/state";

import { excerpt } from "../inline/excerpt";
import { putBesideBlock } from "../interaction/blockEdgeTyping";
import { takesBlockBelow } from "../structure/underBlock";
import { AS_MARKDOWN, CODE, COPIED_FROM, IN_PLACE, inCode, MARKED, pasteInPlace, pastedElsewhere } from "./copiedFrom";
import { lastCut, undoneCut } from "./lastCut";
import { htmlToMarkdown, isComposeClipboardHtml } from "./htmlToMarkdown";

function pasteBesideBlock(view: EditorView, text: string): boolean {
  const { main, ranges } = view.state.selection;
  const plain = text.replace(/\r\n?/g, "\n");
  return ranges.length === 1 && main.empty && plain.trim() !== "" && !view.state.readOnly && putBesideBlock(view, main.from, plain, "input.paste");
}

function insertText(view: EditorView, text: string, userEvent: "input.paste" | "input.paste.verbatim" | typeof AS_MARKDOWN = "input.paste"): void {
  if (pasteBesideBlock(view, text)) return;
  view.dispatch(view.state.replaceSelection(text), {
    userEvent,
    scrollIntoView: true,
  });
}

/** Puts back what was cut last; false for any other text. */
function pasteBack(view: EditorView, text: string): boolean {
  const back = view.state.readOnly ? null : undoneCut(view.state, text);
  if (back) view.dispatch({ ...back, userEvent: IN_PLACE, scrollIntoView: true });
  return back !== null;
}

/** Pastes several lines this editor copied; false for any other text. What is
 *  selected already stays as it is. */
function pasteCopied(view: EditorView, text: string, from: string): boolean {
  const { main } = view.state.selection;
  if (!main.empty && !view.state.readOnly && text.includes("\n") && excerpt(view.state, main.from, main.to) === text) {
    view.dispatch({ selection: { anchor: main.to }, scrollIntoView: true });
    return true;
  }
  // As it is written, this text would join a drawn block it stands before.
  if ((!text.endsWith("\n") || takesBlockBelow(text)) && pasteBesideBlock(view, text)) return true;
  if (from === MARKED && !view.state.readOnly) {
    insertText(view, text, AS_MARKDOWN);
    return true;
  }
  if (from === "" || view.state.readOnly || (!from.startsWith(CODE) && inCode(view.state, view.state.selection.main.from))) return false;
  const inPlace = pasteInPlace(view.state, text, from);
  if (inPlace) view.dispatch({ ...inPlace, userEvent: IN_PLACE, scrollIntoView: true });
  else insertText(view, pastedElsewhere(view.state, text, from));
  return true;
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
      if (!pasteBack(view, text) && !pasteCopied(view, text, data.getData(COPIED_FROM)) && !pasteBesideBlock(view, text)) return false;
      event.preventDefault();
      return true;
    }
    event.preventDefault();
    insertText(view, markdown, AS_MARKDOWN);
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
          if (text) insertText(view, text, "input.paste.verbatim");
        })
        .catch(() => {});
      return true;
    },
  },
]);

/** The paste half of clipboard interop; compose after imageInsertHandlers. */
export const markdownPaste: Extension = [lastCut, pasteHandler, verbatimPasteKeymap];
