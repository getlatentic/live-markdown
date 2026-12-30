/**
 * @latentic/live-markdown-core — a rich markdown editor on CodeMirror 6,
 * with no UI framework in it.
 *
 * Headings, lists, tables, images, math, and footnotes render inline while the
 * file on disk stays plain markdown. `value` in / `onChange` out is always a
 * markdown string — no AST translation, no format lock-in.
 *
 * Host-environment concerns (image storage, asset resolution, link opening,
 * toolbar, selection UI) are injected through props/slots, each with a
 * browser-friendly default, so the editor runs unmodified in a plain browser or
 * a desktop shell.
 */

// ── Core value types ─────────────────────────────────────────────────────────
export type { SourceRange, DocumentTextChange } from "./types";

// ── Host-environment seam types ──────────────────────────────────────────────
export type {
  ResolveImageSrc,
  SaveImageBytes,
  OpenExternalUrl,
} from "./codemirror/core";

// ── Editing commands (for building custom toolbars) ──────────────────────────
export { formatCommands, blockCommands } from "./codemirror/format";
export { onEditorUpdate } from "./codemirror/updateBus";
// Structural position queries resolve from this, never from a bare
// `syntaxTree` — which only covers what the viewport has driven the parser
// through (see the doc on `treeAt`).
export { treeAt } from "./codemirror/core";

// ── Decoration engine + theme ────────────────────────────────────────────────
export { markdownDecorationsPlugin, editorBaseTheme } from "./codemirror/core";
// The rendering contract: one rule per node name, combinators for the common
// shapes, a facet for extension-contributed rules.
export {
  nodeRulesFacet,
  mark,
  line,
  headingLine,
  hideAlways,
  raw,
  structural,
  type NodeRule,
  type NodeRules,
  type NodeContext,
  type Paint,
} from "./codemirror/core";
// The other half of the rendering contract, for the constructs Lezer does NOT
// parse. Wikilinks, `==highlight==`, footnote refs and `$math$` are found by
// scanning text, so a renderer that walks the tree cannot see them; a feature
// contributes its pattern and its markup here instead. `escapeText` is what a
// rule's `render` needs to neutralise markup in document content.
export {
  inlineScanRulesFacet,
  scanInline,
  escapeText,
  escapeAttr,
  type InlineScanRule,
  type InlineScanMatch,
} from "./codemirror/core";

// ── Extension system ─────────────────────────────────────────────────────────
export {
  type MarkdownExtension,
  type ToolbarContribution,
  type CaretContextSnapshot,
  mergeExtensions,
  // Deprecated alias; see the note on `mergeExtensions`.
  composeExtensions,
  type ComposedExtension,
  highlightExtension,
  footnoteExtension,
  formExtension,
  htmlExtension,
  mathExtension,
  mermaidExtension,
  tableExtension,
  wikilinkExtension,
} from "./codemirror/extensions";
// KaTeX is fetched on the first expression, so anything that MEASURES rendered
// math — an export, a test — has to wait for it.
export { mathTypesettingSettled, renderMathInto } from "./codemirror/math/mathWidget";
// Formulas put in, picked and changed from a panel of the host's.
export { caretToEditor, typeAtCaret } from "./codemirror/core/heldInput";
export { type Formula, type FormulaText, formulaToPut, putFormula } from "./codemirror/math/formula";
export { formulaEditing, type OpenFormula } from "./codemirror/math/formulaEditing";

// Whether a sign typed at a place is text, for a menu that a sign opens.
// HTML put in and changed from a host's own panel.
export { type HtmlBlock, htmlToPut, putHtml } from "./codemirror/html/putHtml";
export { type HtmlProblem, htmlProblem, sanitizedHtml } from "./codemirror/html/htmlText";
export { drawHtml } from "./codemirror/html/htmlWidget";
export { type OpenHtml, openHtmlFacet } from "./codemirror/html/htmlEditing";
export { isProse } from "./codemirror/format/putBlock";

// A form's text as its questions and answers, for an export.
export type { Limit } from "./codemirror/form/formKind";
export { type Question, type QuestionKind, readForm } from "./codemirror/form/formText";

// Mermaid rendering, reusable outside the editor: the document export ships
// the same SVGs the editor shows; the clipboard embeds pre-rasterised PNGs.
// Concrete module path on purpose — mermaidRender is CodeMirror-free, and the
// mermaid barrel star-exports the CM StateField alongside it.
export {
  renderMermaidToSvg,
  getCachedMermaidPng,
  warmMermaidPng,
  isMermaidFenceInfo,
  type MermaidRenderResult,
} from "./codemirror/mermaid/mermaidRender";

// Synchronous fence highlighting for the clipboard's HTML flavor.
export {
  highlightFenceSpans,
  type HighlightedSpan,
} from "./codemirror/code";

// ── Image pipeline ───────────────────────────────────────────────────────────
export {
  insertImageBlob,
  buildImageMarkdown,
  extractImageBlobs,
  extractImageFiles,
  type ImageInsertOptions,
  type ImageInsertResult,
} from "./imageInsert";
export {
  imageInsertHandlers,
  pickImageFileForCaret,
  showImageActionMenu,
} from "./codemirror/image";
// The event contract is CodeMirror-free (see imageEditEvent) so a host can
// listen for it without pulling the editor into its initial bundle — hence
// the concrete module path, not the image barrel.
export {
  IMAGE_EDIT_ALT_EVENT,
  type ImageEditAltEventDetail,
} from "./codemirror/image/imageEditEvent";
export {
  type ImageResolveContext,
  defaultResolveImageSrc,
  hasUriScheme,
  computeFileDir,
  isAbsolutePath,
  dirnamePath,
  joinPath,
} from "./imageSrcResolver";

// ── Frontmatter ──────────────────────────────────────────────────────────────
// For a host with a CodeMirror editor of its own: a file saved with its line endings.
export { fileText, keepLineEndings, lineEndingsOf } from "./lineEndings";
export {
  parseFrontmatter,
  serializeMarkdown,
  setFrontmatterField,
  type Frontmatter,
  type FrontmatterValue,
  type MarkdownDocument,
} from "./frontmatter";

// ── Link resolution (wiki + workspace links) ─────────────────────────────────
export {
  parseWikilinkBody,
  resolveWikilinkTarget,
} from "./links/wikilink";
export {
  resolveWorkspaceLink,
  type ResolvedWorkspaceLink,
  type ResolveWorkspaceLinkOptions,
} from "./links/workspaceLink";

// ── The editing rules, for a CodeMirror view the host owns ───────────────────
export { editingStack, editingStackWith } from "./codemirror/editingStack";

// ── Line keys a host adds ────────────────────────────────────────────────────
export { type LineKeyPress, type LineKeyRule, type LineKindReader } from "./codemirror/lineKeys/hostRules";
export { type Action as LineKeyAction, type LineKeyName } from "./codemirror/lineKeys/table";
export { kindOfLine, type CaretAt, type LineKind } from "./codemirror/lineKeys/lineKind";
export { type HostLine } from "./codemirror/lineKeys/hostRules";

// ── The editor, for any host: an element in, a handle out ────────────────────
export {
  createMarkdownEditor,
  type MarkdownEditor,
  type MarkdownEditorMode,
  type MarkdownEditorOptions,
  type MarkdownEditorSettings,
} from "./createMarkdownEditor";
export { selectionSnapshot, watchSelection, type EditorSelectionSnapshot } from "./codemirror/selectionSnapshot";

// ── One text in several editors ──────────────────────────────────────────────
export { SharedDocument, type SharedDocumentEvents } from "./sharedText/sharedDocument";
export type { Pushed, SharedCopy, SharedNews, SharedSnapshot, SharedUpdate, ViewId } from "./sharedText/sharedCopy";

// ── A file of any size, shown a few windows at a time ────────────────────────
export { createPagedMarkdownView, type PagedMarkdownView, type PagedViewOptions } from "./paged/pagedView";
export { type PagedSource, type PagedWindow } from "./paged/source";
export { memorySource } from "./paged/memorySource";
export {
  caretContext,
  caretContextsEqual,
  watchCaretContext,
  EMPTY_CARET_CONTEXT,
} from "./codemirror/caretContext";
