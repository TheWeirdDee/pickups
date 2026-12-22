import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { newLine } from "../src/core/changes";
import type { MasterLine, PickupItem } from "../src/core/types";
import { guessRoles, isTicked } from "../static/app/src/xlsx/languages";
import { guessHeaderRow, isEmptySheet, layoutOf, readFile, rowsOf, withLineIdColumn, UnreadableFile } from "../static/app/src/xlsx/read";
import { writePickups, writeScript } from "../static/app/src/xlsx/write";
import { parseCsv } from "../static/app/src/xlsx/csv";

async function source(): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("VO Script v3");
  sheet.addRow(["Client: Harbour", null, null, null, "Translations"]);
  sheet.mergeCells("A1:D1");
  sheet.mergeCells("E1:I1");
  sheet.addRow(["Line ID", "Scene", "Character", "English master", "Japanese", "Japanese recorded", "Arabic", "Arabic recorded", "Max seconds"]);
  sheet.addRow(["A1", 1, "Guide", "Welcome aboard.", "ようこそ。", "Yes", "مرحبًا بكم.", "x", 3.5]);
  sheet.addRow([]);
  sheet.addRow(["A2", 2, "Guide", { richText: [{ text: "Mind " }, { text: "the gap." }] }, "足元注意。", null, "انتبه.", null, "0:04"]);
  sheet.getColumn(4).width = 44;
  sheet.getCell("D2").font = { bold: true };
  return new Uint8Array(await workbook.xlsx.writeBuffer()).buffer;
}

async function imported() {
  const [sheet] = await readFile("script.xlsx", await source());
  if (!sheet) throw new Error("no sheet");
  const headerRow = guessHeaderRow(sheet);
  const roles = guessRoles(sheet.rows[headerRow] ?? []);
  return { sheet, headerRow, roles, rows: rowsOf(sheet, headerRow, roles), layout: layoutOf(sheet, headerRow, roles) };
}

const toLine = (row: Awaited<ReturnType<typeof imported>>["rows"][number]): MasterLine => newLine({
  id: `m${row.row}`, productionId: "p", lineId: row.lineId ?? "", position: row.row,
  edit: { speaker: row.speaker, text: row.text, limit: row.limit, notes: row.notes }, kept: row.kept, languages: row.languages, pinned: true,
});

async function open(data: Uint8Array<ArrayBuffer>): Promise<ExcelJS.Worksheet> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(data.buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error("no sheet");
  return sheet;
}

describe("spreadsheet", () => {
  it("reads merged headers, right-to-left text, rich text and clock times", async () => {
    const { headerRow, roles, rows } = await imported();
    expect(headerRow).toBe(1);
    expect(roles.map((role) => role.kind)).toEqual(
      ["line_id", "keep", "speaker", "master", "language_text", "language_recorded", "language_text", "language_recorded", "limit"]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ lineId: "A1", limit: "3.5", kept: { 1: "1" }, languages: { ja: { text: "ようこそ。", recorded: true }, ar: { recorded: true } } });
    expect(rows[1]).toMatchObject({ text: "Mind the gap.", limit: "4", languages: { ar: { text: "انتبه.", recorded: false } } });
  });

  it("writes the script back cell for cell", async () => {
    const { layout, rows } = await imported();
    const before = await open(new Uint8Array(await source()));
    const after = await open(await writeScript(layout, rows.map(toLine)));
    expect(after.name).toBe("VO Script v3");
    expect(after.model.merges).toEqual(before.model.merges);
    expect(after.getColumn(4).width).toBe(44);
    expect(after.getCell("D2").font.bold).toBe(true);
    for (const [from, to] of [[1, 1], [2, 2], [3, 3], [5, 4]] as const) {
      for (let column = 1; column <= 9; column += 1) {
        expect(after.getRow(to).getCell(column).text, `row ${from} column ${column}`).toBe(before.getRow(from).getCell(column).text);
      }
    }
  });

  it("writes only pickup rows, with the change columns at the far right", async () => {
    const { layout, rows } = await imported();
    const lines = rows.map(toLine);
    const line = lines[1];
    if (!line) throw new Error("no line");
    const item: PickupItem = {
      id: "i", productionId: "p", changeSetId: "p-CS-2", masterLineId: line.id, lineId: "A2", code: "ja", status: "approved", wasRecorded: true,
      speaker: "Guide", before: "Mind the gap.", after: "Mind the step.", limit: "4", notes: "", fromVersion: 1, toVersion: 2,
      verdict: "re_record", approvedText: "段差注意。", decidedBy: null, decidedByName: null, decidedAt: null, overruleReason: null,
      jiraIssueKey: null, jiraMissing: false, carriedInto: null,
    };
    const sheet = await open(await writePickups(layout, "ja", [item], new Map(lines.map((entry) => [entry.id, entry]))));
    expect(sheet.rowCount).toBe(3);
    expect(sheet.getRow(2).getCell(10).text).toBe("Previous text");
    expect([4, 5, 9, 10, 11].map((column) => sheet.getRow(3).getCell(column).text))
      .toEqual(["Mind the step.", "段差注意。", "0:04", "Mind the gap.", "CS-2: master text changed"]);
  });

  it("adds a Line ID column when the file has none", async () => {
    const { sheet, headerRow } = await imported();
    const roles = guessRoles(sheet.rows[headerRow] ?? []).map((role) => (role.kind === "line_id" ? { kind: "keep" as const } : role));
    const layout = withLineIdColumn(layoutOf(sheet, headerRow, roles));
    expect(layout.columns.at(-1)).toMatchObject({ index: 9, header: "Line ID", role: { kind: "line_id" } });
    expect(layout.addedLineId).toBe(true);
  });

  it("reads CSV with quotes and semicolons, and refuses other files", async () => {
    expect(parseCsv('\ufeffa;b\r\n"x;1";"say ""hi""\nagain"')).toEqual([["a", "b"], ["x;1", 'say "hi"\nagain']]);
    await expect(readFile("script.docx", new ArrayBuffer(4))).rejects.toBeInstanceOf(UnreadableFile);
    await expect(readFile("script.xlsx", new ArrayBuffer(4))).rejects.toBeInstanceOf(UnreadableFile);
    const [empty] = await readFile("empty.csv", new ArrayBuffer(0));
    expect(empty && isEmptySheet(empty)).toBe(true);
  });

  it("recognises language headers and recorded flags", () => {
    expect(guessRoles(["ID", "Source", "FR", "FR recorded", "pt-BR", "Deutsch", "日本語", "Internal"])).toEqual([
      { kind: "line_id" }, { kind: "master" }, { kind: "language_text", code: "fr" }, { kind: "language_recorded", code: "fr" },
      { kind: "language_text", code: "pt-br" }, { kind: "language_text", code: "de" }, { kind: "language_text", code: "ja" }, { kind: "keep" },
    ]);
    expect(["Yes", " x ", "TRUE", "no", ""].map(isTicked)).toEqual([true, true, true, false, false]);
  });
});
