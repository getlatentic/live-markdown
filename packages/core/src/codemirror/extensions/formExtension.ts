import { formBlocks } from "../form/formBlocks";
import { formTheme } from "../form/formTheme";
import { formTyping } from "../form/formTyping";
import { openForm } from "../form/openForm";
import { type MarkdownExtension } from "./types";

export const formExtension: MarkdownExtension = {
  name: "@compose/form",
  version: "0.1.0",
  description: "Draws closed ```form fences as forms to fill in. The answers are kept in the fence as plain text.",
  extensions: [openForm, formBlocks, formTyping, formTheme],
};
