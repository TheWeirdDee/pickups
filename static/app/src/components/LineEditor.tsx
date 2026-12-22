import { useEffect, useMemo, useRef, useState } from "react";
import Button from "@atlaskit/button/new";
import Heading from "@atlaskit/heading";
import Textfield from "@atlaskit/textfield";
import Textarea from "@atlaskit/textarea";
import type { DraftEdit } from "../../../../src/core/types";
import type { StoredLine } from "../../../../src/shared/api";
import { classifyEdit, impactOf } from "../../../../src/core/changes";
import { parseSeconds } from "../../../../src/core/decimal";
import { copy } from "../content/copy";
import { call } from "../lib/bridge";
import { useProduction } from "../lib/production";
import { useRouter } from "../lib/router";
import { ImpactStrip } from "./Impact";
import { Failure, Field, Note, useAction } from "./ui";

interface Props {
  line: StoredLine;
  drafted: DraftEdit | null;
  onClose: () => void;
  onReload: () => Promise<void>;
  onDraft: (edit: DraftEdit) => Promise<void>;
}

/** Side panel for one master line. The strip shows the cost before anything is saved. */
export function LineEditor({ line, drafted, onClose, onReload, onDraft }: Props) {
  const { production, reload } = useProduction();
  const { go } = useRouter();
  const action = useAction();
  const [base, setBase] = useState(line);
  const [text, setText] = useState(drafted?.text ?? line.text);
  const [speaker, setSpeaker] = useState(drafted?.speaker ?? line.speaker);
  const [limit, setLimit] = useState((drafted ? drafted.limit : line.limit) ?? "");
  const [notes, setNotes] = useState(drafted?.notes ?? line.notes);
  const [conflict, setConflict] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    area.current?.focus();
    panel.current?.scrollIntoView({ block: "nearest" });
  }, []);

  const seconds = limit.trim() === "" ? null : limit.trim() === base.limit ? base.limit : parseSeconds(limit);
  const badLimit = limit.trim() !== "" && seconds === null;
  const edit = useMemo(() => ({ text, speaker, limit: seconds, notes }), [text, speaker, seconds, notes]);
  const kind = badLimit ? "none" : classifyEdit(base, edit);
  const impact = useMemo(() => impactOf([{ before: base, after: edit }], production.languages), [base, edit, production.languages]);
  const draftEdit: DraftEdit = { masterLineId: base.id, rev: base.rev, ...edit };
  const ready = kind === "change" && text.trim() !== "";

  const save = () => action.run(async () => {
    const saved = await call("saveEdits", { productionId: production.id, edits: [draftEdit] });
    if (!saved.ok) {
      setBase(saved.conflict);
      setConflict(true);
      await onReload();
      return;
    }
    await reload();
    go("p", production.id, "change", saved.changeSetId);
  });

  return (
    <aside ref={panel} className="side" aria-label={copy.editor.title(line.lineId)} onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
      <div className="row spread">
        <Heading as="h2" size="medium">{copy.editor.title(line.lineId)}</Heading>
        <Button appearance="subtle" onClick={onClose}>{copy.common.close}</Button>
      </div>
      {conflict && <Note tone="warning">{copy.matrix.conflict}</Note>}
      <div className="field">
        <span className="label">{copy.editor.old}</span>
        <p className="old script" dir="auto">{base.text}</p>
      </div>
      <Field label={copy.editor.next}>
        {(id) => <Textarea ref={area} id={id} value={text} dir="auto" minimumRows={3} onChange={(event) => setText(event.currentTarget.value)} />}
      </Field>
      <div className="impact-slot">
        {kind === "change" ? <ImpactStrip impact={impact} /> : <p className="impact quiet">{kind === "spacing" ? copy.editor.spacing : copy.editor.same}</p>}
      </div>
      <div className="row two">
        <Field label={copy.editor.speaker}>
          {(id) => <Textfield id={id} value={speaker} dir="auto" onChange={(event) => setSpeaker(event.currentTarget.value)} />}
        </Field>
        <Field label={copy.editor.limit} error={badLimit ? copy.editor.badLimit : null}>
          {(id) => <Textfield id={id} value={limit} inputMode="decimal" isInvalid={badLimit} onChange={(event) => setLimit(event.currentTarget.value)} />}
        </Field>
      </div>
      <Field label={copy.editor.notes} hint={notes !== base.notes && kind !== "change" ? copy.editor.saveNotes : undefined}>
        {(id) => <Textfield id={id} value={notes} dir="auto" onChange={(event) => setNotes(event.currentTarget.value)} />}
      </Field>
      {action.error && <Failure message={action.error} />}
      <div className="row wrap">
        <Button appearance="primary" isDisabled={!ready} isLoading={action.busy} onClick={() => void save()}>{copy.editor.save}</Button>
        <Button isDisabled={!ready || action.busy} onClick={() => void action.run(() => onDraft(draftEdit))}>{copy.editor.add}</Button>
        <Button appearance="subtle" onClick={onClose}>{copy.common.cancel}</Button>
      </div>
    </aside>
  );
}
