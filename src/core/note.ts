import type { PickupItem } from "./types";

/** Short note beside each pickup, in the page table and the spreadsheet. */
export function changeNote(item: Pick<PickupItem, "before" | "after" | "changeSetId">): string {
  const set = /CS-\d+$/.exec(item.changeSetId)?.[0] ?? "";
  return item.before === item.after ? `${set}: speaker or limit changed` : `${set}: master text changed`;
}
