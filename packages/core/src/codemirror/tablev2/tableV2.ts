import { type Extension } from "@codemirror/state";

import { heldInput } from "../core/heldInput";
import { tableField } from "../table/tableField";
import { type CellEditingSurface } from "./cellEditingSurface";
import { tableV2Sync } from "./tableV2Sync";

/** The V2 table extension: widget field, surface synchronisation, and the
 *  text of an open cell for whoever saves. */
export function tableV2(surface: CellEditingSurface): Extension {
  return [tableField, tableV2Sync(surface), heldInput.of(surface)];
}
