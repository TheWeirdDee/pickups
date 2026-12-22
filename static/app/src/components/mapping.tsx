import { useMemo } from "react";
import type { ColumnRole } from "../../../../src/core/types";
import type { ImportRow } from "../../../../src/core/matching";
import { copy } from "../content/copy";
import type { Sheet } from "../xlsx/read";
import { LANGUAGES, languageName } from "../xlsx/languages";

export function roleKey(role: ColumnRole): string {
  return "code" in role ? `${role.kind}:${role.code}` : role.kind;
}

const SINGLE = ["line_id", "speaker", "master", "limit", "notes", "keep"] as const;

function roleOf(key: string): ColumnRole {
  const single = SINGLE.find((kind) => kind === key);
  if (single) return { kind: single };
  const [kind, code = ""] = key.split(/:(.*)/s);
  return { kind: kind === "language_recorded" ? "language_recorded" : "language_text", code };
}

export function roleName(role: ColumnRole): string {
  if (role.kind === "language_text") return copy.importing.textOf(languageName(role.code));
  if (role.kind === "language_recorded") return copy.importing.recordedOf(languageName(role.code));
  return copy.importing.roles[role.kind];
}

/** The first role used on two columns, if any. */
export function repeatedRole(roles: readonly ColumnRole[]): string | null {
  const seen = new Set<string>();
  for (const role of roles) {
    if (role.kind === "keep") continue;
    if (seen.has(roleKey(role))) return roleName(role);
    seen.add(roleKey(role));
  }
  return null;
}

export function mappingProblem(roles: readonly ColumnRole[]): string | null {
  const repeated = repeatedRole(roles);
  if (repeated) return copy.importing.twice(repeated);
  return roles.some((role) => role.kind === "master") ? null : copy.importing.noMaster;
}

export function columnLetter(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : columnLetter(Math.floor(index / 26) - 1) + columnLetter(index % 26);
}

export function ColumnMapping({ sheet, headerRow, roles, onChange }: {
  sheet: Sheet; headerRow: number; roles: ColumnRole[]; onChange: (roles: ColumnRole[]) => void;
}) {
  const headers = sheet.rows[headerRow] ?? [];
  const known = useMemo(() => {
    const codes = new Set(LANGUAGES.map(([code]) => code));
    const extra = roles.flatMap((role) => ("code" in role && !codes.has(role.code) ? [role.code] : []));
    return [...LANGUAGES.map(([code, name]) => ({ code, name })), ...extra.map((code) => ({ code, name: code }))];
  }, [roles]);
  return (
    <div className="mapping">
      {roles.map((role, index) => {
        const header = headers[index]?.trim() || copy.importing.noHeader(columnLetter(index));
        const sample = sheet.rows.slice(headerRow + 1).find((row) => row[index]?.trim())?.[index] ?? "";
        return (
          <label key={index} className="map-column">
            <span className="map-header" dir="auto">{header}</span>
            <span className="map-sample" dir="auto">{sample}</span>
            <select value={roleKey(role)} onChange={(event) => onChange(roles.map((entry, at) => (at === index ? roleOf(event.target.value) : entry)))}>
              {SINGLE.map((kind) => <option key={kind} value={kind}>{copy.importing.roles[kind]}</option>)}
              <optgroup label={copy.importing.roles.language_text}>
                {known.map(({ code, name }) => <option key={code} value={`language_text:${code}`}>{copy.importing.textOf(name)}</option>)}
              </optgroup>
              <optgroup label={copy.importing.roles.language_recorded}>
                {known.map(({ code, name }) => <option key={code} value={`language_recorded:${code}`}>{copy.importing.recordedOf(name)}</option>)}
              </optgroup>
            </select>
          </label>
        );
      })}
    </div>
  );
}

export function RowsPreview({ rows, codes }: { rows: readonly ImportRow[]; codes: readonly string[] }) {
  return (
    <div className="scroll">
      <table>
        <caption>{copy.importing.preview}</caption>
        <thead>
          <tr>
            <th>{copy.matrix.columns.id}</th><th>{copy.matrix.columns.speaker}</th><th>{copy.matrix.columns.master}</th><th>{copy.matrix.columns.limit}</th>
            {codes.map((code) => <th key={code}>{languageName(code)}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 10).map((row) => (
            <tr key={row.row}>
              <td>{row.lineId ?? ""}</td><td dir="auto">{row.speaker}</td><td dir="auto">{row.text}</td><td>{row.limit ?? ""}</td>
              {codes.map((code) => (
                <td key={code} dir="auto">{row.languages[code]?.text}{row.languages[code]?.recorded && <span className="hint"> {copy.matrix.recorded}</span>}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
