import { useMemo, useState } from "react";
import Button from "@atlaskit/button/new";
import Heading from "@atlaskit/heading";
import type { ColumnRole } from "../../../../src/core/types";
import type { ImportPlan } from "../../../../src/shared/api";
import type { ImportRow, Resolution, RowMatch } from "../../../../src/core/matching";
import { duplicateIds, editFrom, matchRows, numberRepeats } from "../../../../src/core/matching";
import { impactOf } from "../../../../src/core/changes";
import { wordDiff } from "../../../../src/core/text";
import { copy } from "../content/copy";
import { call } from "../lib/bridge";
import { lineMap, loadLines, useProduction } from "../lib/production";
import { useRouter } from "../lib/router";
import { useLoad } from "../lib/useLoad";
import { FilePanel } from "../components/FilePanel";
import { ImpactStrip } from "../components/Impact";
import { ColumnMapping, mappingProblem, roleKey } from "../components/mapping";
import { useSpreadsheet } from "../components/useSpreadsheet";
import { Diff, Failure, Note, Skeleton, useAction } from "../components/ui";
import { rowsOf } from "../xlsx/read";
import { guessRoles } from "../xlsx/languages";

type Tab = keyof typeof copy.master.tabs;
const TABS: Tab[] = ["unclear", "changed", "new", "removed", "moved", "unchanged"];
/** Parts stay well under the size limit of one call, even for three-byte scripts. */
const PART = 100_000;

export function ImportMaster() {
  const { production, reload } = useProduction();
  const { go } = useRouter();
  const loaded = useLoad(() => loadLines(production.id), production.id);
  const stored = useMemo(() => new Map(production.layout.columns.map((column) => [column.header.trim().toLowerCase(), column.role])), [production.layout]);
  const guess = (headers: string[]): ColumnRole[] => {
    const known = headers.map((header) => (header.trim() ? stored.get(header.trim().toLowerCase()) : undefined));
    const used = new Set(known.flatMap((role) => (role && role.kind !== "keep" ? [roleKey(role)] : [])));
    return guessRoles(headers).map((role, index) => known[index] ?? (used.has(roleKey(role)) ? { kind: "keep" } : role));
  };
  const state = useSpreadsheet(guess);
  const action = useAction();
  const [resolutions, setResolutions] = useState<Resolution[]>([]);
  const [chosen, setChosen] = useState<Tab | null>(null);
  const { file } = state;

  const sameLayout = !file || file.roles.every((_, index) => {
    const header = (file.sheet.rows[file.headerRow]?.[index] ?? "").trim();
    return header === "" || stored.has(header.toLowerCase());
  }) && production.layout.columns.every((column) =>
    column.role.kind === "keep" || "code" in column.role || (production.layout.addedLineId && column.role.kind === "line_id") ||
    file.roles.some((role) => role.kind === column.role.kind));
  const problem = file ? mappingProblem(file.roles) : null;

  const lines = loaded.data?.lines;
  const byId = useMemo(() => lineMap(lines ?? []), [lines]);
  const incoming = useMemo(() => {
    if (!file || state.empty || problem) return null;
    const rows = rowsOf(file.sheet, file.headerRow, file.roles);
    if (duplicateIds(rows.map((row) => row.lineId)) > 0) {
      const ids = numberRepeats(rows.map((row) => row.lineId));
      rows.forEach((row, index) => { if (row.lineId) row.lineId = ids[index] ?? null; });
    }
    const has = (kind: string) => file.roles.some((role) => role.kind === kind);
    return { rows, hasSpeaker: has("speaker"), hasLimit: has("limit"), hasNotes: has("notes") };
  }, [file, state.empty, problem]);

  const result = useMemo(() => {
    if (!incoming || !lines) return null;
    // Columns the new file does not have keep their current values.
    const first = matchRows(lines, incoming.rows, resolutions);
    if (incoming.hasSpeaker && incoming.hasLimit && incoming.hasNotes) return { rows: incoming.rows, match: first };
    const rows = incoming.rows.map((row, index): ImportRow => {
      const match = first.rows.find((entry) => entry.row === index);
      const line = match && "masterLineId" in match ? byId.get(match.masterLineId) : undefined;
      if (!line) return row;
      return {
        ...row, speaker: incoming.hasSpeaker ? row.speaker : line.speaker,
        limit: incoming.hasLimit ? row.limit : line.limit, notes: incoming.hasNotes ? row.notes : line.notes,
      };
    });
    const settled = first.rows.flatMap((entry): Resolution[] =>
      ("masterLineId" in entry ? [{ row: entry.row, action: "same", masterLineId: entry.masterLineId }] : []));
    const skipped = resolutions.filter((entry) => entry.action !== "same");
    return { rows, match: matchRows(lines, rows, [...settled, ...skipped]) };
  }, [incoming, lines, resolutions, byId]);

  const groups = useMemo(() => {
    const by: Record<Tab, RowMatch[]> = { unclear: [], changed: [], new: [], removed: [], moved: [], unchanged: [] };
    for (const match of result?.match.rows ?? []) by[match.kind].push(match);
    return by;
  }, [result]);
  const removed = result?.match.removed ?? [];
  const sizeOf = (tab: Tab): number => (tab === "removed" ? removed.length : groups[tab].length);
  const tab = chosen ?? TABS.find((entry) => sizeOf(entry) > 0) ?? "unchanged";

  const matched = useMemo(() => (result?.match.rows ?? []).flatMap((match) => {
    const row = result?.rows[match.row];
    const line = "masterLineId" in match ? byId.get(match.masterLineId) : undefined;
    return row && line ? [{ match, row, line }] : [];
  }), [result, byId]);
  const impact = useMemo(
    () => impactOf(matched.map(({ row, line }) => ({ before: line, after: editFrom(row) })), production.languages),
    [matched, production.languages]);
  const edited = matched.filter(({ row, line }) =>
    row.text !== line.text || row.speaker !== line.speaker || row.limit !== line.limit || row.notes !== line.notes);
  const nothing = result !== null && groups.unclear.length === 0 && edited.length === 0 && groups.new.length === 0 && groups.moved.length === 0 && removed.length === 0;

  const resolve = (resolution: Resolution) => setResolutions((current) => [...current.filter((entry) => entry.row !== resolution.row), resolution]);
  const save = () => action.run(async () => {
    if (!result) return;
    const keptOf = (row: ImportRow): Record<string, string> => {
      // Kept values follow the stored layout, which may order its columns differently.
      const kept: Record<string, string> = {};
      for (const [index, value] of Object.entries(row.kept)) {
        const header = (file?.sheet.rows[file.headerRow]?.[Number(index)] ?? "").trim().toLowerCase();
        const column = production.layout.columns.find((entry) => entry.header.trim().toLowerCase() === header);
        if (column && header) kept[column.index] = value;
      }
      return kept;
    };
    const order = new Map(result.match.rows.map((match, position) => [match.row, position]));
    const plan: ImportPlan = {
      changed: edited.map(({ row, line }) => ({ masterLineId: line.id, edit: editFrom(row), kept: keptOf(row) })),
      added: groups.new.flatMap((match) => {
        const row = result.rows[match.row];
        return row ? [{ row: { ...row, kept: keptOf(row) }, position: order.get(match.row) ?? 0 }] : [];
      }),
      removed,
      positions: matched.map(({ line, match }) => [line.id, order.get(match.row) ?? 0]),
      revs: Object.fromEntries((lines ?? []).map((line) => [line.id, line.rev])),
    };
    const body = JSON.stringify(plan);
    const stageId = crypto.randomUUID().slice(0, 8);
    const parts = Math.ceil(body.length / PART);
    for (let part = 0; part < parts; part += 1) {
      await call("stagePart", { productionId: production.id, stageId, part, body: body.slice(part * PART, (part + 1) * PART) });
    }
    const { changeSetId } = await call("saveImport", { productionId: production.id, stageId, parts });
    await reload();
    if (changeSetId) go("p", production.id, "change", changeSetId);
    else go("p", production.id);
  });

  if (loaded.error && !lines) return <Failure message={loaded.error} retry={() => void loaded.reload()} />;
  if (!lines) return <Skeleton />;
  return (
    <>
      <Heading as="h2" size="medium">{copy.master.title}</Heading>
      <section className="panel"><FilePanel state={state} prompt={copy.master.drop} /></section>
      {file && !state.empty && (!sameLayout || problem) && (
        <section className="panel">
          <Note tone="warning">{problem ?? copy.master.layout}</Note>
          <ColumnMapping sheet={file.sheet} headerRow={file.headerRow} roles={file.roles} onChange={(roles) => { state.setRoles(roles); setResolutions([]); }} />
        </section>
      )}
      {result && nothing && <Note tone="success">{copy.master.nothing}</Note>}
      {result && !nothing && (
        <section className="panel">
          <p className={groups.unclear.length > 0 ? "headline warn" : "headline"}>
            {groups.unclear.length > 0 ? copy.master.unclear(groups.unclear.length) : copy.master.ready}
          </p>
          {impact.lines > 0 && <ImpactStrip impact={impact} />}
          <div className="tabs" role="tablist">
            {TABS.map((entry) => (
              <button key={entry} type="button" role="tab" aria-selected={entry === tab} onClick={() => setChosen(entry)}>{copy.master.tabs[entry]} <span className="count">{sizeOf(entry)}</span></button>
            ))}
          </div>
          <div role="tabpanel" className="import-rows">
            {sizeOf(tab) === 0 && <p className="hint">{copy.master.empty}</p>}
            {tab === "removed" && removed.map((id) => {
              const line = byId.get(id);
              const recorded = line ? Object.values(line.languages).filter((entry) => entry.recorded).length : 0;
              return line && <div key={id} className="import-row"><strong>{line.lineId}</strong><div><p dir="auto">{line.text}</p><p className="hint">{copy.master.removed(recorded)}</p></div></div>;
            })}
            {tab !== "removed" && groups[tab].slice(0, 300).map((match) => {
              const row = result.rows[match.row];
              if (!row) return null;
              if (match.kind === "unclear") {
                return (
                  <div key={match.row} className="import-row unclear">
                    <div><p className="hint">{copy.importing.headerOption(match.row + 1, row.speaker)}</p><p dir="auto" className="script">{row.text}</p></div>
                    <div>
                      {match.candidates.map((candidate) => {
                        const line = byId.get(candidate.masterLineId);
                        return line && (
                          <div key={line.id} className="candidate">
                            <p dir="auto"><strong>{line.lineId}</strong> {line.speaker}: {line.text}</p>
                            <span className="hint">{copy.master.similar(candidate.similarity)}</span>
                            <Button spacing="compact" onClick={() => resolve({ row: match.row, action: "same", masterLineId: line.id })}>{copy.master.same} {line.lineId}</Button>
                          </div>
                        );
                      })}
                      <div className="row">
                        <Button spacing="compact" onClick={() => resolve({ row: match.row, action: "new" })}>{copy.master.asNew}</Button>
                        <Button spacing="compact" appearance="subtle" onClick={() => resolve({ row: match.row, action: "skip" })}>{copy.master.skip}</Button>
                      </div>
                    </div>
                  </div>
                );
              }
              const line = "masterLineId" in match ? byId.get(match.masterLineId) : undefined;
              const diff = line && tab === "changed" ? wordDiff(line.text, row.text) : null;
              const decided = resolutions.some((entry) => entry.row === match.row);
              return (
                <div key={match.row} className="import-row">
                  <strong>{line?.lineId ?? row.lineId ?? copy.master.tabs.new}</strong>
                  <div>
                    {diff ? <><p><Diff parts={diff.before} side="before" /></p><p><Diff parts={diff.after} side="after" /></p></> : <p dir="auto">{row.text}</p>}
                    {line && row.speaker !== line.speaker && <p className="hint">{copy.matrix.columns.speaker}: {line.speaker} → {row.speaker}</p>}
                    {line && row.limit !== line.limit && <p className="hint">{copy.matrix.columns.limit}: {line.limit ?? copy.common.none} → {row.limit ?? copy.common.none}</p>}
                    {match.kind === "changed" && match.moved && <p className="hint">{copy.master.alsoMoved}</p>}
                    {decided && <Button spacing="compact" appearance="subtle" onClick={() => setResolutions((current) => current.filter((entry) => entry.row !== match.row))}>{copy.master.undo}</Button>}
                  </div>
                </div>
              );
            })}
          </div>
          {action.error && <Failure message={action.error} />}
          <Button appearance="primary" isLoading={action.busy} isDisabled={groups.unclear.length > 0} onClick={() => void save()}>
            {production.lock ? copy.master.save : copy.master.saveOpen}
          </Button>
        </section>
      )}
    </>
  );
}
