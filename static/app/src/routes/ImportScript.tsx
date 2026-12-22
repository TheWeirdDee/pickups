import { useMemo, useRef, useState } from "react";
import Button from "@atlaskit/button/new";
import Heading from "@atlaskit/heading";
import Textfield from "@atlaskit/textfield";
import { duplicateIds, numberRepeats } from "../../../../src/core/matching";
import { copy } from "../content/copy";
import { call } from "../lib/bridge";
import { Go, useRouter } from "../lib/router";
import { FilePanel } from "../components/FilePanel";
import { ColumnMapping, RowsPreview, mappingProblem } from "../components/mapping";
import { useSpreadsheet } from "../components/useSpreadsheet";
import { Busy, Failure, Field, Note, useAction } from "../components/ui";
import { layoutOf, rowsOf, withLineIdColumn } from "../xlsx/read";
import { languageName } from "../xlsx/languages";

const CHUNK = 150;

export function ImportScript() {
  const state = useSpreadsheet();
  const { go } = useRouter();
  const action = useAction();
  const [name, setName] = useState<string | null>(null);
  const [numbered, setNumbered] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  // A failed save picks up where it stopped, as long as the file and mapping stay the same.
  const started = useRef<{ key: string; id: string; sent: number } | null>(null);
  const { file } = state;

  const parsed = useMemo(() => {
    if (!file || state.empty) return null;
    const rows = rowsOf(file.sheet, file.headerRow, file.roles);
    const codes = [...new Set(file.roles.flatMap((role) => ("code" in role ? [role.code] : [])))];
    return {
      rows, codes, duplicates: duplicateIds(rows.map((row) => row.lineId)),
      speakers: new Set(rows.map((row) => row.speaker).filter(Boolean)).size,
      noLimit: rows.filter((row) => row.limit === null).length,
      hasIds: file.roles.some((role) => role.kind === "line_id"),
    };
  }, [file, state.empty]);
  const problem = file ? mappingProblem(file.roles) : null;
  const title = name ?? file?.name.replace(/\.(xlsx|csv)$/i, "") ?? "";
  const blocked = problem ?? (parsed?.rows.length === 0 ? copy.importing.noRows : null) ?? (title.trim() === "" ? copy.settings.badName : null);

  const create = () => action.run(async () => {
    if (!file || !parsed) return;
    const layout = withLineIdColumn(layoutOf(file.sheet, file.headerRow, file.roles));
    const ids = numberRepeats(parsed.rows.map((row) => row.lineId));
    const rows = parsed.rows.map((row, index) => ({ ...row, lineId: ids[index] ?? null }));
    const key = JSON.stringify([title, file.name, file.sheet.name, file.headerRow, file.roles]);
    try {
      if (started.current?.key !== key) {
        const { productionId } = await call("createProduction", { name: title, layout, languages: parsed.codes.map((code) => ({ code, name: languageName(code) })) });
        started.current = { key, id: productionId, sent: 0 };
      }
      const target = started.current;
      while (target.sent < rows.length) {
        setProgress({ done: target.sent, total: rows.length });
        const chunk = rows.slice(target.sent, target.sent + CHUNK);
        await call("addLines", { productionId: target.id, rows: chunk, startPosition: target.sent, last: target.sent + chunk.length >= rows.length });
        target.sent += chunk.length;
      }
      go("p", target.id);
    } finally {
      setProgress(null);
    }
  });

  return (
    <main>
      <nav className="crumbs"><Go to={[]}>{copy.home.title}</Go></nav>
      <Heading as="h1" size="large">{copy.importing.title}</Heading>
      <section className="panel">
        <Heading as="h2" size="small">{copy.importing.file}</Heading>
        <FilePanel state={state} prompt={copy.importing.drop} />
      </section>
      {file && parsed && (
        <section className="panel">
          <Heading as="h2" size="small">{copy.importing.columns}</Heading>
          <ColumnMapping sheet={file.sheet} headerRow={file.headerRow} roles={file.roles} onChange={state.setRoles} />
          {!parsed.hasIds && <Note>{copy.importing.noIds}</Note>}
          {problem ? <Note tone="warning">{problem}</Note> : <RowsPreview rows={parsed.rows} codes={parsed.codes} />}
        </section>
      )}
      {file && parsed && !problem && (
        <section className="panel">
          <Heading as="h2" size="small">{copy.importing.review}</Heading>
          <dl className="figures">
            <div><dt>{copy.importing.counts.lines}</dt><dd>{parsed.rows.length.toLocaleString()}</dd></div>
            <div><dt>{copy.importing.counts.speakers}</dt><dd>{parsed.speakers}</dd></div>
            <div><dt>{copy.importing.counts.languages}</dt><dd>{parsed.codes.length}</dd></div>
            <div><dt>{copy.importing.counts.noLimit}</dt><dd>{parsed.noLimit}</dd></div>
            <div><dt>{copy.importing.counts.duplicates}</dt><dd>{parsed.duplicates}</dd></div>
          </dl>
          {parsed.duplicates > 0 && (
            <Note tone="warning">
              <p>{copy.importing.duplicates(parsed.duplicates)}</p>
              <label className="check"><input type="checkbox" checked={numbered} onChange={(event) => setNumbered(event.target.checked)} /> {copy.importing.number}</label>
            </Note>
          )}
          <Field label={copy.importing.name}>
            {(id) => <Textfield id={id} value={title} onChange={(event) => setName(event.currentTarget.value)} />}
          </Field>
          {blocked && <p className="hint">{blocked}</p>}
          {progress && <Busy>{copy.importing.creating(progress.done, progress.total)}</Busy>}
          {action.error && <Failure message={`${copy.importing.saveError} ${action.error}`} retry={() => void create()} />}
          <Button appearance="primary" isLoading={action.busy} isDisabled={blocked !== null || (parsed.duplicates > 0 && !numbered)} onClick={() => void create()}>
            {copy.importing.create}
          </Button>
        </section>
      )}
    </main>
  );
}
