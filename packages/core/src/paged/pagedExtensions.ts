/** What the paged view's editor is built with. */
import { Annotation, EditorState, type Extension, Transaction } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";

import { markdownDecorationsPlugin } from "../codemirror/core";
import { mergeExtensions } from "../codemirror/extensions/loader";
import type { MarkdownExtension } from "../codemirror/extensions/types";
import { keepHistoryIn, type OwnHistory } from "../codemirror/undo";
import { builtInModules, documentFacets, editingSurface, hostSeams, type DocumentSurroundings, type HostCallbacks } from "../editorSurface";

export interface PagedViewOptions extends DocumentSurroundings, HostCallbacks {
  /** Names the file, as the editor's `filePath` does. */
  filePath?: string;
  /** Modules of the host's own, after the built-in ones. */
  extensions?: readonly MarkdownExtension[];
  /** The byte of the file the view opens at: a place `onMove` gave
   *  earlier. The start of the file without it. */
  startAt?: number;
  /** The view moved: the byte of the file at its top. */
  onMove?: (byte: number) => void;
  /** The user edited the text. The edit is on its way to the source:
   *  `sent()` resolves when it is there. */
  onEdit?: () => void;
  /** The source refused an edit. The view shows the source's text again. */
  onEditFailed?: (error: unknown) => void;
}

/** Marks the transactions that swap windows: they are not the user's edits. */
export const windowSwap = Annotation.define<boolean>();

/** A swap is not the user's to undo. */
export const SWAP = [windowSwap.of(true), Transaction.addToHistory.of(false)];

/** What the view does for its editor. */
interface PagedHost extends OwnHistory {
  /** The text can be edited now. */
  takesEdits(): boolean;
  toStart(): void;
  toEnd(): void;
}

export function extensionsFor(options: PagedViewOptions, editable: boolean, host: PagedHost): Extension[] {
  const merged = mergeExtensions([...builtInModules(), ...(options.extensions ?? [])]);
  return [
    keymap.of([
      { key: "Mod-Home", mac: "Cmd-ArrowUp", run: () => (host.toStart(), true) },
      { key: "Mod-End", mac: "Cmd-ArrowDown", run: () => (host.toEnd(), true) },
    ]),
    // A window's text is the file's, byte for byte: only "\n" ends a line,
    // so a "\r" before it stays in the text and is counted.
    EditorState.lineSeparator.of("\n"),
    EditorState.changeFilter.of((tr) => tr.annotation(windowSwap) === true || host.takesEdits()),
    ...(editable ? [] : [EditorState.readOnly.of(true)]),
    ...editingSurface(merged.grammar, keepHistoryIn(host)),
    ...documentFacets(options, options.filePath),
    ...hostSeams(() => options),
    markdownDecorationsPlugin,
    ...merged.extensions,
    // The editor's scrollbar would show the windows held, not the file.
    EditorView.theme({ ".cm-scroller": { scrollbarWidth: "none" }, ".cm-scroller::-webkit-scrollbar": { display: "none" } }),
  ];
}
