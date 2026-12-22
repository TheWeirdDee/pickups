import Button from "@atlaskit/button/new";
import { copy } from "../content/copy";
import { Busy, DropZone, Failure, Field, Note } from "./ui";
import type { SpreadsheetState } from "./useSpreadsheet";

export function FilePanel({ state, prompt }: { state: SpreadsheetState; prompt: string }) {
  const { file } = state;
  if (state.parsing) return <Busy>{copy.importing.parsing}</Busy>;
  if (!file) {
    return (
      <>
        {state.error && <Failure message={state.error} />}
        <DropZone prompt={prompt} onFile={(picked) => void state.open(picked)} />
      </>
    );
  }
  return (
    <>
      <div className="row wrap">
        <strong>{file.name}</strong>
        <Button spacing="compact" onClick={state.reset}>{copy.importing.change}</Button>
      </div>
      <div className="row wrap">
        <Field label={copy.importing.sheet}>
          {(id) => (
            <select id={id} value={file.sheet.name} onChange={(event) => state.pickSheet(event.target.value)}>
              {file.sheets.map((sheet) => <option key={sheet.name}>{sheet.name}</option>)}
            </select>
          )}
        </Field>
        <Field label={copy.importing.headerRow}>
          {(id) => (
            <select id={id} value={file.headerRow} onChange={(event) => state.pickHeader(Number(event.target.value))}>
              {file.sheet.rows.slice(0, 15).map((row, index) => (
                <option key={index} value={index}>{copy.importing.headerOption(index + 1, row.filter((cell) => cell.trim()).slice(0, 4).join(", "))}</option>
              ))}
            </select>
          )}
        </Field>
      </div>
      {state.empty && <Note tone="warning">{copy.importing.emptySheet}</Note>}
    </>
  );
}
