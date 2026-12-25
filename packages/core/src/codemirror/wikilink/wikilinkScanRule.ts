/** `[[target]]` / `[[target|alias]]` for the string renderers — the label the
 *  editor shows, styled by the same `.cm-wikilink` rule as body text. */

import { parseWikilinkBody } from "../../links/wikilink";
import { escapeText } from "../core/htmlEscape";
import { type InlineScanRule } from "../core/inlineScan";
import { WIKILINK_RE, wikilinkLabel } from "./wikilinkPlugin";

export const wikilinkScanRule: InlineScanRule = {
  name: "wikilink",
  pattern: WIKILINK_RE,
  text: (match) => {
    const body = match[1] ?? "";
    const { target } = parseWikilinkBody(body);
    const label = wikilinkLabel(body);
    return target === "" ? null : { from: 2 + label.from, to: 2 + label.to, open: `[[${target}|`, close: "]]" };
  },
  render: (match) =>
    `<span class="cm-wikilink">${escapeText(parseWikilinkBody(match[1] ?? "").label)}</span>`,
};
