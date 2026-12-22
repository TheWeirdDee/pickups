import ExcelJS from "exceljs";
import type { ColumnRole, SheetLayout } from "../../../../src/core/types";
import type { ImportRow } from "../../../../src/core/matching";
import { parseSeconds } from "../../../../src/core/decimal";
import { parseCsv } from "./csv";
import { isTicked } from "./languages";

export interface Sheet {
  name: string;
  /** Cell text by row and column, both starting at zero. */
  rows: string[][];
  widths: (number | null)[];
  merges: string[];
  rightToLeft: boolean;
  styles: Record<string, string>;
  heights: Record<number, number>;
}

export class UnreadableFile extends Error {}

function dateText(value: Date): string {
  // Excel stores a bare time as a moment on its first day.
  if (value.getUTCFullYear() <= 1900) {
    const seconds = value.getUTCHours() * 3600 + value.getUTCMinutes() * 60 + value.getUTCSeconds();
    const part = value.getUTCMilliseconds() > 0 ? `.${String(value.getUTCMilliseconds()).padStart(3, "0").replace(/0+$/, "")}` : "";
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}${part}`;
  }
  return value.toISOString().slice(0, 10);
}

function valueText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return dateText(value);
  if (typeof value === "object") {
    if ("richText" in value) return value.richText.map((run) => run.text).join("");
    if ("hyperlink" in value) return valueText(value.text);
    if ("error" in value) return String(value.error);
    if ("result" in value) return valueText(value.result);
    return "";
  }
  return typeof value === "boolean" ? (value ? "TRUE" : "FALSE") : String(value);
}

const HEADER_ROWS_KEPT = 15;

function readSheet(sheet: ExcelJS.Worksheet): Sheet {
  const rows: string[][] = [];
  const styles: Record<string, string> = {};
  const heights: Record<number, number> = {};
  const columns = sheet.columnCount;
  sheet.eachRow({ includeEmpty: true }, (row, number) => {
    const cells: string[] = [];
    for (let column = 1; column <= columns; column += 1) {
      const cell = row.getCell(column);
      cells.push(valueText(cell.value));
      if (number <= HEADER_ROWS_KEPT && Object.keys(cell.style).length > 0) {
        styles[`${number - 1}:${column - 1}`] = JSON.stringify(cell.style);
      }
    }
    if (number <= HEADER_ROWS_KEPT && row.height) heights[number - 1] = row.height;
    rows[number - 1] = cells;
  });
  // ExcelJS types views as always present, but a sheet without a saved view has none.
  const views: Partial<ExcelJS.WorksheetView>[] | null = sheet.views;
  const view = views?.[0];
  return {
    name: sheet.name, rows, styles, heights,
    widths: Array.from({ length: columns }, (_, index) => sheet.getColumn(index + 1).width ?? null),
    merges: sheet.model.merges,
    rightToLeft: view?.rightToLeft ?? false,
  };
}

export async function readFile(name: string, data: ArrayBuffer): Promise<Sheet[]> {
  if (/\.csv$/i.test(name)) {
    const bytes = new Uint8Array(data);
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : "utf-8";
    const rows = parseCsv(new TextDecoder(encoding).decode(data));
    const columns = Math.max(0, ...rows.map((row) => row.length));
    return [{
      name: name.replace(/\.csv$/i, "").replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Script",
      rows: rows.map((row) => Array.from({ length: columns }, (_, index) => row[index] ?? "")),
      widths: Array.from({ length: columns }, () => null), merges: [], rightToLeft: false, styles: {}, heights: {},
    }];
  }
  if (!/\.xlsx$/i.test(name)) throw new UnreadableFile(name);
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(data);
  } catch {
    throw new UnreadableFile(name);
  }
  return workbook.worksheets.map(readSheet);
}

export function isEmptySheet(sheet: Sheet): boolean {
  return !sheet.rows.some((row) => row.some((cell) => cell.trim() !== ""));
}

/** The first row where most columns are filled is almost always the header row. */
export function guessHeaderRow(sheet: Sheet): number {
  const filled = sheet.rows.slice(0, HEADER_ROWS_KEPT).map((row) =>
    new Set(row.map((cell) => cell.trim()).filter((cell) => cell !== "")).size);
  const most = Math.max(0, ...filled);
  return Math.max(0, filled.findIndex((count) => count > 0 && count >= most * 0.7));
}

function mergeRow(range: string): number {
  return Number(/\d+$/.exec(range)?.[0] ?? 0);
}

export function layoutOf(sheet: Sheet, headerRow: number, roles: readonly ColumnRole[]): SheetLayout {
  const headers = sheet.rows[headerRow] ?? [];
  return {
    sheetName: sheet.name, headerRow, rightToLeft: sheet.rightToLeft,
    addedLineId: false,
    merges: sheet.merges.filter((range) => mergeRow(range) <= headerRow + 1),
    headerRows: sheet.rows.slice(0, headerRow + 1).map((cells, row) => ({
      height: sheet.heights[row] ?? null,
      cells: cells.map((text, column) => ({ column, text, style: sheet.styles[`${row}:${column}`] ?? null })),
    })),
    columns: roles.map((role, index) => ({ index, header: headers[index] ?? "", width: sheet.widths[index] ?? null, role })),
  };
}

/** Adds a Line ID column at the far right when the file has none. */
export function withLineIdColumn(layout: SheetLayout): SheetLayout {
  if (layout.columns.some((column) => column.role.kind === "line_id")) return layout;
  const index = Math.max(-1, ...layout.columns.map((column) => column.index)) + 1;
  return {
    ...layout, addedLineId: true,
    columns: [...layout.columns, { index, header: "Line ID", width: 12, role: { kind: "line_id" } }],
    headerRows: layout.headerRows.map((row, number) =>
      number === layout.headerRow
        ? { ...row, cells: [...row.cells, { column: index, text: "Line ID", style: row.cells.at(-1)?.style ?? null }] }
        : row),
  };
}

/** Script rows as Pickups reads them. Rows with no master text are skipped. */
export function rowsOf(sheet: Sheet, headerRow: number, roles: readonly ColumnRole[]): ImportRow[] {
  const result: ImportRow[] = [];
  for (const cells of sheet.rows.slice(headerRow + 1)) {
    const row: ImportRow = { row: result.length, lineId: null, speaker: "", text: "", limit: null, notes: "", kept: {}, languages: {} };
    const language = (code: string): { text: string; recorded: boolean } => (row.languages[code] ??= { text: "", recorded: false });
    roles.forEach((role, index) => {
      const value = cells?.[index] ?? "";
      switch (role.kind) {
        case "line_id": row.lineId = value.trim() || null; break;
        case "speaker": row.speaker = value.trim(); break;
        case "master": row.text = value; break;
        case "notes": row.notes = value; break;
        case "language_text": language(role.code).text = value; break;
        case "limit":
          row.limit = parseSeconds(value);
          if (value) row.kept[index] = value;
          break;
        case "language_recorded":
          language(role.code).recorded = isTicked(value);
          if (value) row.kept[index] = value;
          break;
        default: if (value) row.kept[index] = value;
      }
    });
    if (row.text.trim() !== "") result.push(row);
  }
  return result;
}
