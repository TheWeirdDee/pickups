import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import Button from "@atlaskit/button/new";
import Heading from "@atlaskit/heading";
import Textfield from "@atlaskit/textfield";
import type { DraftEdit, LanguageConfig } from "../../../../src/core/types";
import type { StoredLine } from "../../../../src/shared/api";
import type { CellState } from "../../../../src/core/pinning";
import { cellState } from "../../../../src/core/pinning";
import { impactOf } from "../../../../src/core/changes";
import { parseSeconds } from "../../../../src/core/decimal";
import { copy } from "../content/copy";
import { CallError, call } from "../lib/bridge";
import { date, download, fileName } from "../lib/format";
import { lineMap, loadLines, useProduction } from "../lib/production";
import { Go, useRouter } from "../lib/router";
import { useLoad } from "../lib/useLoad";
import { Dialog } from "../components/Dialog";
import { ImpactStrip } from "../components/Impact";
import { LineEditor } from "../components/LineEditor";
import { Empty, Failure, Field, Note, Skeleton, StateChip, useAction } from "../components/ui";
import { writeScript } from "../xlsx/write";

const STATES: CellState[] = ["not_translated", "translated", "in_step", "behind", "pickup_open"];

/** Text that turns into an editor on click and saves when it loses focus. */
function EditableText({ value, label, multiline = true, onSave }: { value: string; label: string; multiline?: boolean; onSave: (next: string) => Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null) {
    return (
      <button type="button" className={value ? "cell-text script" : "cell-text empty-text"} dir="auto" aria-label={`${label}: ${value || copy.matrix.addText}`} onClick={() => setDraft(value)}>
        {value || copy.matrix.addText}
      </button>
    );
  }
  const finish = async (save: boolean) => {
    if (save && draft !== value) await onSave(draft);
    setDraft(null);
  };
  const shared = {
    autoFocus: true, value: draft, dir: "auto" as const, "aria-label": label, className: "cell-input",
    onChange: (event: { target: { value: string } }) => setDraft(event.target.value),
    onBlur: () => void finish(true),
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === "Escape") void finish(false);
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        void finish(true);
      }
    },
  };
  return multiline ? <textarea rows={3} {...shared} /> : <input {...shared} />;
}

interface RowActions {
  edit(id: string): void;
  saveMaster(row: StoredLine, change: Partial<Pick<StoredLine, "text" | "speaker" | "limit">>): Promise<void>;
  saveLimit(row: StoredLine, next: string): Promise<void>;
  saveText(row: StoredLine, code: string, text: string): Promise<void>;
  setRecorded(row: StoredLine, code: string, recorded: boolean): Promise<void>;
}

/** Memoized, so scrolling only draws the rows that come into view. */
const MatrixRow = memo(function MatrixRow({ row, index, top, languages, columns, open, actions, measure, productionId, locked, selected, start }: {
  row: StoredLine; index: number; top: number; languages: LanguageConfig[]; columns: string; open: ReadonlyMap<string, string>; actions: RowActions;
  measure: (element: HTMLElement | null) => void; productionId: string; locked: boolean; selected: boolean; start: boolean;
}) {
  return (
    <div
      data-index={index} ref={measure} role="row" aria-rowindex={index + 2}
      className={`grid-row${start ? " start" : ""}${selected ? " selected" : ""}`}
      style={{ gridTemplateColumns: columns, transform: `translateY(${top}px)`, position: "absolute", top: 0, left: 0, right: 0 }}
    >
      <span role="cell" className="id">{row.lineId}</span>
      <span role="cell" dir="auto">
        {locked ? row.speaker : <EditableText multiline={false} value={row.speaker} label={copy.matrix.columns.speaker} onSave={(next) => actions.saveMaster(row, { speaker: next })} />}
      </span>
      <span role="cell">
        {locked ? (
          <button type="button" className="cell-text script master" dir="auto" onClick={() => actions.edit(row.id)}>{row.text}</button>
        ) : <EditableText value={row.text} label={copy.matrix.columns.master} onSave={(next) => actions.saveMaster(row, { text: next })} />}
        {start && (locked ? <button type="button" className="start-note" onClick={() => actions.edit(row.id)}>{copy.matrix.start}</button> : <span className="start-note">{copy.matrix.start}</span>)}
      </span>
      <span role="cell">
        {locked ? (row.limit ? copy.common.seconds(row.limit) : "") : (
          <EditableText multiline={false} value={row.limit ?? ""} label={copy.matrix.columns.limit} onSave={(next) => actions.saveLimit(row, next)} />
        )}
      </span>
      {languages.map((entry) => {
        const cell = row.languages[entry.code];
        const current = cellState(row, cell, open.has(`${row.id}|${entry.code}`));
        const changeSet = open.get(`${row.id}|${entry.code}`);
        return (
          <span role="cell" key={entry.code} className={`language-cell ${current}`} title={cell?.updatedBy && cell.updatedAt ? copy.matrix.editedBy(cell.updatedBy, date(cell.updatedAt)) : undefined}>
            <EditableText
              key={cell?.text ?? ""} value={cell?.text ?? ""} label={entry.name}
              onSave={(next) => actions.saveText(row, entry.code, next)}
            />
            <span className="row chip-row">
              {changeSet ? <Go to={["p", productionId, "change", changeSet, entry.code]} className="chip-link"><StateChip state={current} /></Go> : <StateChip state={current} />}
              {cell?.text.trim() && !changeSet && (
                <label className="check small">
                  <input
                    type="checkbox" checked={cell.recorded}
                    onChange={(event) => {
                      void actions.setRecorded(row, entry.code, event.target.checked);
                    }}
                  /> {copy.matrix.recorded}
                </label>
              )}
            </span>
          </span>
        );
      })}
    </div>
  );
});

export function Matrix({ highlighted }: { highlighted?: string }) {
  const { production, draft, reload } = useProduction();
  const productionId = production.id;
  const { go } = useRouter();
  const loaded = useLoad(() => loadLines(productionId), productionId);
  const action = useAction();
  const [search, setSearch] = useState("");
  const [speaker, setSpeaker] = useState("");
  const [language, setLanguage] = useState("");
  const [state, setState] = useState<CellState | "">("");
  const [editing, setEditing] = useState<string | null>(highlighted ?? null);
  const [locking, setLocking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [conflict, setConflict] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const languages = useMemo(
    () => (language ? production.languages.filter((entry) => entry.code === language) : production.languages),
    [language, production.languages]);

  const lines = useMemo(() => (loaded.data?.lines ?? []).filter((line) => !line.removed), [loaded.data]);
  const open = useMemo(() => {
    const pickups = new Map<string, string>();
    for (const pickup of loaded.data?.openPickups ?? []) pickups.set(`${pickup.masterLineId}|${pickup.code}`, pickup.changeSetId);
    return pickups;
  }, [loaded.data]);
  const stateOf = (line: StoredLine, code: string): CellState => cellState(line, line.languages[code], open.has(`${line.id}|${code}`));

  const needle = search.trim().toLowerCase();
  const shown = lines.filter((line) => {
    if (speaker && line.speaker !== speaker) return false;
    if (state && !languages.some((entry) => stateOf(line, entry.code) === state)) return false;
    if (needle === "") return true;
    return [line.lineId, line.text, line.speaker, ...languages.map((entry) => line.languages[entry.code]?.text ?? "")]
      .some((text) => text.toLowerCase().includes(needle));
  });
  const speakers = useMemo(() => [...new Set(lines.map((line) => line.speaker).filter(Boolean))].sort(), [lines]);
  const counts = useMemo(() => {
    let recorded = 0;
    let behind = 0;
    for (const line of lines) for (const entry of Object.values(line.languages)) {
      if (!entry.recorded) continue;
      recorded += 1;
      if ((entry.pinnedVersion ?? 0) < line.version) behind += 1;
    }
    return { recorded, behind };
  }, [lines]);

  const virtual = useVirtualizer({ count: shown.length, getScrollElement: () => scroller.current, estimateSize: () => 104, overscan: 8, getItemKey: (index) => shown[index]?.id ?? index });
  // Brings the practice line, or a line opened from a link, into view once.
  const target = highlighted ?? production.highlightLineId;
  const placed = useRef(false);
  useEffect(() => {
    const index = lines.findIndex((entry) => entry.id === target);
    if (placed.current || index < 0) return;
    placed.current = true;
    if (highlighted || lines[index]?.version === 1) virtual.scrollToIndex(index, { align: "center" });
  }, [lines, target, highlighted, virtual]);
  const columns = `96px 112px minmax(280px, 1.4fr) 72px ${languages.map(() => "minmax(220px, 1fr)").join(" ")}`;
  const width = 560 + languages.length * 220;
  const line = lines.find((entry) => entry.id === editing);

  const saved = (work: () => Promise<{ ok: boolean } | undefined>) => action.run(async () => {
    const result = await work();
    setConflict(result?.ok === false);
    await loaded.reload();
  });
  const saveMaster = (target: StoredLine, change: Partial<Pick<StoredLine, "text" | "speaker" | "limit">>) => saved(() =>
    call("saveMasterCell", {
      productionId, masterLineId: target.id, rev: target.rev,
      edit: { text: target.text, speaker: target.speaker, limit: target.limit, notes: target.notes, ...change },
    }));
  const saveLimit = async (target: StoredLine, next: string) => {
    const limit = parseSeconds(next);
    if (next.trim() !== "" && limit === null) await action.run(() => Promise.reject(new CallError(copy.editor.badLimit)));
    else await saveMaster(target, { limit });
  };
  const latest = useRef({ saveMaster, saveLimit, saved });
  latest.current = { saveMaster, saveLimit, saved };
  const actions = useMemo<RowActions>(() => ({
    edit: setEditing,
    saveMaster: (row, change) => latest.current.saveMaster(row, change),
    saveLimit: (row, next) => latest.current.saveLimit(row, next),
    saveText: (row, code, text) => latest.current.saved(() =>
      call("saveLanguageText", { productionId, masterLineId: row.id, code, before: row.languages[code]?.text ?? "", text })),
    setRecorded: (row, code, recorded) => latest.current.saved(() => call("setRecorded", { productionId, masterLineId: row.id, code, recorded })),
  }), [productionId]);
  const exportScript = () => action.run(async () =>
    download(fileName(production.name), await writeScript(production.layout, lines)));
  const saveDraft = async (edits: DraftEdit[]) => {
    await call("saveDraft", { productionId, edits });
    await reload();
  };
  const clear = () => { setSearch(""); setSpeaker(""); setLanguage(""); setState(""); };

  if (loaded.error && !loaded.data) return <Failure message={loaded.error} retry={() => void loaded.reload()} />;
  if (!loaded.data) return <Skeleton rows={10} />;

  return (
    <div className={line && production.lock ? "matrix with-side" : "matrix"}>
      <div className="matrix-main">
        <div className="toolbar">
          <div className="row wrap">
            {production.lock
              ? <span className="hint">{copy.matrix.locked(production.lock.by.name, date(production.lock.at))}</span>
              : <Button appearance="primary" onClick={() => setLocking(true)}>{copy.matrix.lock}</Button>}
            <Button onClick={() => go("p", productionId, "import")}>{copy.matrix.importNew}</Button>
            <Button onClick={() => void exportScript()}>{copy.matrix.export}</Button>
            <Button onClick={() => setAdding(true)}>{copy.matrix.addLanguage}</Button>
          </div>
          <div className="row wrap filters">
            <input type="search" value={search} placeholder={copy.matrix.search} aria-label={copy.matrix.search} onChange={(event) => setSearch(event.target.value)} />
            <select value={speaker} aria-label={copy.matrix.speaker} onChange={(event) => setSpeaker(event.target.value)}>
              <option value="">{copy.matrix.speaker}: {copy.matrix.all}</option>
              {speakers.map((entry) => <option key={entry}>{entry}</option>)}
            </select>
            <select value={language} aria-label={copy.matrix.language} onChange={(event) => setLanguage(event.target.value)}>
              <option value="">{copy.matrix.language}: {copy.matrix.all}</option>
              {production.languages.map((entry) => <option key={entry.code} value={entry.code}>{entry.name}</option>)}
            </select>
            <select value={state} aria-label={copy.matrix.state} onChange={(event) => setState(STATES.find((entry) => entry === event.target.value) ?? "")}>
              <option value="">{copy.matrix.state}: {copy.matrix.all}</option>
              {STATES.map((entry) => <option key={entry} value={entry}>{copy.matrix.states[entry]}</option>)}
            </select>
          </div>
        </div>
        {action.error && <Failure message={action.error} />}
        {conflict && <Note tone="warning">{copy.matrix.conflict}</Note>}
        {draft && <DraftStrip lines={lines} edits={draft.edits} onSave={saveDraft} onReload={loaded.reload} />}
        {production.languages.length === 0 && <Note>{copy.matrix.noLanguages}</Note>}
        {shown.length === 0 ? <Empty action={<Button onClick={clear}>{copy.matrix.clear}</Button>}>{copy.matrix.noResults}</Empty> : (
          <div className="grid-scroll" ref={scroller} tabIndex={0} role="table" aria-rowcount={shown.length + 1} aria-label={production.name}>
            <div className="grid-row grid-head" role="row" style={{ gridTemplateColumns: columns, minWidth: width }}>
              <span role="columnheader">{copy.matrix.columns.id}</span><span role="columnheader">{copy.matrix.columns.speaker}</span>
              <span role="columnheader">{copy.matrix.columns.master}</span><span role="columnheader">{copy.matrix.columns.limit}</span>
              {languages.map((entry) => (
                <span role="columnheader" key={entry.code}><Go to={["p", productionId, "language", entry.code]}>{entry.name}</Go></span>
              ))}
            </div>
            <div role="rowgroup" style={{ height: virtual.getTotalSize(), position: "relative", minWidth: width }}>
              {virtual.getVirtualItems().map((item) => {
                const row = shown[item.index];
                if (!row) return null;
                return (
                  <MatrixRow
                    key={item.key} index={item.index} top={item.start} row={row} languages={languages} columns={columns} open={open} actions={actions}
                    measure={virtual.measureElement} productionId={productionId} locked={production.lock !== null} selected={row.id === editing}
                    start={row.id === production.highlightLineId && row.version === 1}
                  />
                );
              })}
            </div>
          </div>
        )}
        <p className="footer">{copy.matrix.footer(lines.length, counts.recorded, counts.behind)}</p>
      </div>
      {line && production.lock && (
        <LineEditor
          key={line.id} line={line} drafted={draft?.edits.find((edit) => edit.masterLineId === line.id) ?? null}
          onClose={() => setEditing(null)} onReload={loaded.reload}
          onDraft={async (edit) => {
            await saveDraft([...(draft?.edits ?? []).filter((entry) => entry.masterLineId !== edit.masterLineId), edit]);
            setEditing(null);
          }}
        />
      )}
      
        {locking && <LockDialog lines={lines} onClose={() => setLocking(false)} onLocked={async () => { await Promise.all([reload(), loaded.reload()]); }} />}
        {adding && <AddLanguage onClose={() => setAdding(false)} />}
      
    </div>
  );
}

function DraftStrip({ lines, edits, onSave, onReload }: { lines: StoredLine[]; edits: DraftEdit[]; onSave: (edits: DraftEdit[]) => Promise<void>; onReload: () => Promise<void> }) {
  const { production, reload } = useProduction();
  const { go } = useRouter();
  const action = useAction();
  const [conflict, setConflict] = useState(false);
  const byId = useMemo(() => lineMap(lines), [lines]);
  const impact = useMemo(() => impactOf(edits.flatMap((edit) => {
    const before = byId.get(edit.masterLineId);
    return before ? [{ before, after: edit }] : [];
  }), production.languages), [edits, byId, production.languages]);
  const create = () => action.run(async () => {
    const saved = await call("saveEdits", { productionId: production.id, edits });
    if (!saved.ok) {
      const next = edits.map((edit) => (edit.masterLineId === saved.conflict.id ? { ...edit, rev: saved.conflict.rev } : edit));
      await onSave(next);
      await onReload();
      setConflict(true);
      return;
    }
    await reload();
    go("p", production.id, "change", saved.changeSetId);
  });
  return (
    <section className="draft">
      <Heading as="h2" size="small">{copy.editor.draftTitle}</Heading>
      <ul>
        {edits.map((edit) => (
          <li key={edit.masterLineId}>
            <strong>{byId.get(edit.masterLineId)?.lineId}</strong> <span dir="auto">{edit.text}</span>{" "}
            <Button spacing="compact" appearance="subtle" onClick={() => void action.run(() => onSave(edits.filter((entry) => entry !== edit)))}>{copy.editor.drop}</Button>
          </li>
        ))}
      </ul>
      <ImpactStrip impact={impact} draft />
      {conflict && <Note tone="warning">{copy.matrix.conflict}</Note>}
      {action.error && <Failure message={action.error} />}
      <Button appearance="primary" isLoading={action.busy} onClick={() => void create()}>{copy.editor.saveDraft}</Button>
    </section>
  );
}

function LockDialog({ lines, onClose, onLocked }: { lines: StoredLine[]; onClose: () => void; onLocked: () => Promise<void> }) {
  const { production } = useProduction();
  const action = useAction();
  const filled = (code: string): number => lines.filter((line) => line.languages[code]?.text.trim()).length;
  const pinned = production.languages.reduce((sum, language) => sum + filled(language.code), 0);
  return (
    <Dialog
      title={copy.lock.title} onClose={onClose}
      actions={<>
        <Button appearance="subtle" onClick={onClose}>{copy.common.cancel}</Button>
        <Button
          appearance="primary" isLoading={action.busy}
          onClick={() => void action.run(async () => { await call("lockMaster", { productionId: production.id }); await onLocked(); onClose(); })}
        >{copy.lock.confirm}</Button>
      </>}
    >
        <p>{copy.lock.body(pinned)}</p>
        <ul>
          {production.languages.map((language) => {
            const gaps = lines.length - filled(language.code);
            return gaps > 0 && <li key={language.code}>{copy.lock.gap(language.name, gaps)}</li>;
          })}
        </ul>
        {action.error && <Failure message={action.error} />}
      </Dialog>
  );
}

function AddLanguage({ onClose }: { onClose: () => void }) {
  const { production, reload } = useProduction();
  const action = useAction();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  return (
    <Dialog
      title={copy.matrix.addLanguage} onClose={onClose}
      actions={<>
        <Button appearance="subtle" onClick={onClose}>{copy.common.cancel}</Button>
        <Button
          appearance="primary" isLoading={action.busy} isDisabled={!name.trim() || !code.trim()}
          onClick={() => void action.run(async () => { await call("addLanguage", { productionId: production.id, name, code }); await reload(); onClose(); })}
        >{copy.common.save}</Button>
      </>}
    >
        <Field label={copy.matrix.languageName}>{(id) => <Textfield id={id} value={name} onChange={(event) => setName(event.currentTarget.value)} />}</Field>
        <Field label={copy.matrix.languageCode}>{(id) => <Textfield id={id} value={code} onChange={(event) => setCode(event.currentTarget.value)} />}</Field>
        {action.error && <Failure message={action.error} />}
      </Dialog>
  );
}
