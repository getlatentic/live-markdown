/**
 * Node tests parse under "never runs out": a transaction's parse otherwise
 * stops after 20 ms, so how far the tree reaches, and what its readers count,
 * would depend on how busy the machine is. A test that wants a parse cut
 * short sets that budget itself, over this one.
 */
import { setParseBudget } from "./src/codemirror/core/parseBudget";

setParseBudget("never runs out");
