/** The files `record.test.ts` writes, as they are in the repository. */
import table from "../../../model/line-keys.tsv?raw";
import uncovered from "../../../model/line-keys.uncovered.tsv?raw";
import tla from "../../../model/LineKeysRules.tla?raw";
import hostTable from "../../../model/host-example/line-keys.tsv?raw";
import hostTla from "../../../model/host-example/LineKeysRules.tla?raw";
import type { Recorded } from "./parts";

export const EDITOR: Recorded = { table, tla, uncovered };
export const HOST_EXAMPLE: Recorded = { table: hostTable, tla: hostTla, uncovered: "" };
