import { htmlBlocks } from "../html/htmlBlocks";
import { htmlEditing } from "../html/htmlEditing";
import { type MarkdownExtension } from "./types";

export const htmlExtension: MarkdownExtension = {
  name: "@compose/html",
  version: "0.1.0",
  description: "Draws blocks of HTML that go over several lines, with no scripts. A double-click opens one to be changed.",
  extensions: [htmlBlocks, htmlEditing],
};
