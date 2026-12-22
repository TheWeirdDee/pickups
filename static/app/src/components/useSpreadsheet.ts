import { useState } from "react";
import type { ColumnRole } from "../../../../src/core/types";
import { copy } from "../content/copy";
import type { Sheet } from "../xlsx/read";
import { guessHeaderRow, isEmptySheet, readFile } from "../xlsx/read";
import { guessRoles } from "../xlsx/languages";

export interface OpenFile {
  name: string;
  sheets: Sheet[];
  sheet: Sheet;
  headerRow: number;
  roles: ColumnRole[];
}

type Guess = (headers: string[]) => ColumnRole[];

/** Reads a spreadsheet and holds the sheet, header row and column roles the producer picks. */
export function useSpreadsheet(guess: Guess = guessRoles) {
  const [file, setFile] = useState<OpenFile | null>(null);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const place = (name: string, sheets: Sheet[], sheet: Sheet, headerRow = guessHeaderRow(sheet)): OpenFile => {
    const width = Math.max(0, ...sheet.rows.map((row) => row.length));
    const headers = Array.from({ length: width }, (_, index) => sheet.rows[headerRow]?.[index] ?? "");
    return { name, sheets, sheet, headerRow, roles: guess(headers) };
  };

  return {
    file, parsing, error,
    empty: file !== null && isEmptySheet(file.sheet),
    async open(source: File): Promise<void> {
      setParsing(true);
      setError(null);
      try {
        const sheets = await readFile(source.name, await source.arrayBuffer());
        const sheet = sheets.find((entry) => !isEmptySheet(entry)) ?? sheets[0];
        if (!sheet) throw new Error("no sheets");
        setFile(place(source.name, sheets, sheet));
      } catch {
        setFile(null);
        setError(copy.importing.unsupported);
      } finally {
        setParsing(false);
      }
    },
    pickSheet(name: string): void {
      const sheet = file?.sheets.find((entry) => entry.name === name);
      if (file && sheet) setFile(place(file.name, file.sheets, sheet));
    },
    pickHeader(row: number): void {
      if (file) setFile(place(file.name, file.sheets, file.sheet, row));
    },
    setRoles(roles: ColumnRole[]): void {
      if (file) setFile({ ...file, roles });
    },
    reset: () => setFile(null),
  };
}

export type SpreadsheetState = ReturnType<typeof useSpreadsheet>;
