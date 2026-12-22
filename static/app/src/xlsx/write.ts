import ExcelJS from "exceljs";
import type { MasterLine, PickupItem, SheetLayout } from "../../../../src/core/types";
import { parseSeconds } from "../../../../src/core/decimal";
import { changeNote } from "../../../../src/core/note";
import { isTicked } from "./languages";

type Cell = string | number;

function limitCell(line: MasterLine, column: number, limit: string | null): Cell {
  const original = line.kept[column];
  if (original !== undefined && parseSeconds(original) === limit) return /^\d+(\.\d+)?$/.test(original) ? Number(original) : original;
  return limit === null ? "" : Number(limit);
}

function recordedCell(line: MasterLine, column: number, recorded: boolean): Cell {
  const original = line.kept[column] ?? "";
  return isTicked(original) === recorded ? original : recorded ? "Yes" : "";
}

/** One script row in the stored column order. */
function cellsFor(layout: SheetLayout, line: MasterLine, pickup: { item: PickupItem; code: string } | null): Map<number, Cell> {
  const cells = new Map<number, Cell>();
  for (const { index, role } of layout.columns) {
    switch (role.kind) {
      case "line_id": cells.set(index, line.lineId); break;
      case "speaker": cells.set(index, pickup?.item.speaker ?? line.speaker); break;
      case "master": cells.set(index, pickup?.item.after ?? line.text); break;
      case "limit": cells.set(index, limitCell(line, index, pickup ? pickup.item.limit : line.limit)); break;
      case "notes": cells.set(index, line.notes); break;
      case "language_text": {
        const text = line.languages[role.code]?.text ?? "";
        cells.set(index, pickup?.code === role.code ? (pickup.item.approvedText ?? text) : text);
        break;
      }
      case "language_recorded":
        cells.set(index, pickup?.code === role.code ? "" : recordedCell(line, index, line.languages[role.code]?.recorded ?? false));
        break;
      default: cells.set(index, line.kept[index] ?? "");
    }
  }
  return cells;
}

function startSheet(layout: SheetLayout, extra: string[]): { workbook: ExcelJS.Workbook; sheet: ExcelJS.Worksheet; extraAt: number } {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(layout.sheetName, { views: [{ rightToLeft: layout.rightToLeft }] });
  const extraAt = Math.max(-1, ...layout.columns.map((column) => column.index)) + 1;
  layout.headerRows.forEach((row, number) => {
    const target = sheet.getRow(number + 1);
    if (row.height) target.height = row.height;
    for (const cell of row.cells) {
      const written = target.getCell(cell.column + 1);
      if (cell.text !== "") written.value = cell.text;
      if (cell.style) written.style = JSON.parse(cell.style);
    }
  });
  const header = sheet.getRow(layout.headerRow + 1);
  for (const column of layout.columns) {
    if (column.width !== null) sheet.getColumn(column.index + 1).width = column.width;
    if (header.getCell(column.index + 1).value === null && column.header) header.getCell(column.index + 1).value = column.header;
  }
  const lastStyle = layout.headerRows[layout.headerRow]?.cells.at(-1)?.style;
  extra.forEach((text, offset) => {
    const cell = header.getCell(extraAt + offset + 1);
    cell.value = text;
    if (lastStyle) cell.style = JSON.parse(lastStyle);
    sheet.getColumn(extraAt + offset + 1).width = 40;
  });
  for (const range of layout.merges) sheet.mergeCells(range);
  return { workbook, sheet, extraAt };
}

function addRow(sheet: ExcelJS.Worksheet, cells: Map<number, Cell>, number: number): void {
  const row = sheet.getRow(number);
  for (const [column, value] of cells) {
    if (value === "") continue;
    const cell = row.getCell(column + 1);
    cell.value = value;
    if (typeof value === "string") cell.alignment = { wrapText: true, vertical: "top" };
  }
}

async function finish(workbook: ExcelJS.Workbook): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

/** The studio's spreadsheet: stored layout, pickup rows only, and two columns at the far right. */
export async function writePickups(layout: SheetLayout, code: string, items: readonly PickupItem[], lines: ReadonlyMap<string, MasterLine>) {
  const { workbook, sheet, extraAt } = startSheet(layout, ["Previous text", "Change note"]);
  items.forEach((item, index) => {
    const line = lines.get(item.masterLineId);
    if (!line) return;
    const cells = cellsFor(layout, line, { item, code });
    cells.set(extraAt, item.before);
    cells.set(extraAt + 1, changeNote(item));
    addRow(sheet, cells, layout.headerRow + 2 + index);
  });
  return finish(workbook);
}

/** The whole script as it stands now, in the stored layout. */
export async function writeScript(layout: SheetLayout, lines: readonly MasterLine[]) {
  const { workbook, sheet } = startSheet(layout, []);
  lines.filter((line) => !line.removed).forEach((line, index) => addRow(sheet, cellsFor(layout, line, null), layout.headerRow + 2 + index));
  return finish(workbook);
}

export async function writeTable(name: string, headers: string[], rows: string[][]) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(name);
  sheet.addRow(headers).font = { bold: true };
  rows.forEach((row) => sheet.addRow(row));
  sheet.columns.forEach((column) => { column.width = 24; });
  return finish(workbook);
}
