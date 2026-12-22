import type { ChangeSet, MasterLine, PickupItem, Production } from "../core/types";
import { changeSetName } from "./deps";

type Adf = Record<string, unknown>;

function paragraph(label: string, value: string): Adf {
  return {
    type: "paragraph",
    content: [
      { type: "text", text: `${label}: `, marks: [{ type: "strong" }] },
      { type: "text", text: value === "" ? "None" : value },
    ],
  };
}

export function subtaskSummary(item: PickupItem): string {
  return `${item.lineId} ${item.speaker}: re-record`.replace(/\s+/g, " ").slice(0, 250);
}

export function subtaskDescription(item: PickupItem): object {
  return {
    type: "doc", version: 1,
    content: [
      paragraph("New text", item.approvedText ?? ""),
      paragraph("Duration limit", item.limit === null ? "" : `${item.limit} s`),
      paragraph("Note", item.notes),
      paragraph("Master before", item.before),
      paragraph("Master after", item.after),
    ],
  };
}

export function parentSummary(production: Production, changeSet: ChangeSet, language: string): string {
  return `Pickups ${changeSetName(changeSet.number)} ${language}: ${production.name}`.slice(0, 250);
}

export function parentDescription(production: Production, language: string, count: number): object {
  return {
    type: "doc", version: 1,
    content: [
      paragraph("Production", production.name),
      paragraph("Language", language),
      paragraph("Lines to re-record", String(count)),
    ],
  };
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function table(headers: string[], rows: string[][]): string {
  const row = (tag: "th" | "td", cells: string[]): string =>
    `<tr>${cells.map((cell) => `<${tag}><p>${escapeHtml(cell)}</p></${tag}>`).join("")}</tr>`;
  return `<table><tbody>${row("th", headers)}${rows.map((cells) => row("td", cells)).join("")}</tbody></table>`;
}

/** Pickup rows in the studio's own column order, with the change columns at the far right. */
export function pickupTable(production: Production, code: string, items: readonly PickupItem[], lines: ReadonlyMap<string, MasterLine>) {
  const columns = [...production.layout.columns].sort((a, b) => a.index - b.index).filter((column) => {
    const { role } = column;
    if (role.kind === "language_text") return role.code === code;
    return role.kind !== "language_recorded" && role.kind !== "keep";
  });
  const headers = [...columns.map((column) => column.header || " "), "Previous text", "Change note"];
  const rows = items.map((item) => {
    const line = lines.get(item.masterLineId);
    const cells = columns.map(({ role }) => {
      switch (role.kind) {
        case "line_id": return item.lineId;
        case "speaker": return item.speaker;
        case "master": return item.after;
        case "limit": return item.limit ?? "";
        case "notes": return line?.notes ?? item.notes;
        default: return item.approvedText ?? "";
      }
    });
    return [...cells, item.before, changeNote(item)];
  });
  return { headers, rows };
}

export function changeNote(item: Pick<PickupItem, "before" | "after" | "changeSetId">): string {
  const set = /CS-\d+$/.exec(item.changeSetId)?.[0] ?? "";
  return item.before === item.after ? `${set}: speaker or limit changed` : `${set}: master text changed`;
}

export function pageTitle(production: Production, language: string, changeSet: ChangeSet): string {
  return `${production.name}: pickup script, ${language}, ${changeSetName(changeSet.number)}`;
}

export function pageBody(input: {
  production: Production; code: string; items: readonly PickupItem[]; lines: ReadonlyMap<string, MasterLine>; parentKey: string | null;
}): string {
  const { headers, rows } = pickupTable(input.production, input.code, input.items, input.lines);
  const jira = input.parentKey ? ` Jira: ${escapeHtml(input.parentKey)}.` : "";
  return `<p>${input.items.length} lines to re-record.${jira} The spreadsheet is attached to this page.</p>${table(headers, rows)}`;
}

export function reportBody(headline: string, headers: string[], rows: string[][], footer: string): string {
  return `<p><strong>${escapeHtml(headline)}</strong></p>${table(headers, rows)}<p>${escapeHtml(footer)}</p>`;
}
