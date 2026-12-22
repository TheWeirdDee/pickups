import { useState } from "react";
import Button from "@atlaskit/button/new";
import Textarea from "@atlaskit/textarea";
import Textfield from "@atlaskit/textfield";
import type { Decimal, Verdict } from "../../../../src/core/types";
import type { Decision, ReviewItem } from "../../../../src/shared/api";
import { checkFit } from "../../../../src/core/fit";
import { wordDiff } from "../../../../src/core/text";
import { copy } from "../content/copy";
import { call } from "../lib/bridge";
import { Diff, Failure, Field, StatusChip, VerdictLabel, useAction } from "./ui";

function FitNote({ text, limit, rate }: { text: string; limit: Decimal | null; rate: Decimal | null }) {
  const { estimate, fit } = checkFit(text, limit, rate);
  if (estimate === null) return <p className="fit">{copy.changes.noEstimate}</p>;
  if (fit === "unknown" || limit === null) return <p className="fit">{copy.changes.estimate(estimate)}</p>;
  return <p className={`fit ${fit}`}>{fit === "fits" ? copy.changes.fits(estimate, limit) : copy.changes.tooLong(estimate, limit)}</p>;
}

/** One pickup: what changed, what is proposed, and the reviewer's decision. */
export function PickupReview({ item, rate, canReview, onDecided }: { item: ReviewItem; rate: Decimal | null; canReview: boolean; onDecided: () => Promise<void> }) {
  const action = useAction();
  const [mode, setMode] = useState<"view" | "edit" | "overrule" | "by_hand">("view");
  const [text, setText] = useState("");
  const [reason, setReason] = useState("");
  const [verdict, setVerdict] = useState<Verdict>("re_record");
  const { proposal } = item;
  const diff = wordDiff(item.before, item.after);
  const undecided = item.status === "needs_verdict" && item.carriedInto === null;
  const tooLong = (draft: string): boolean => checkFit(draft, item.limit, rate).fit === "too_long";
  const decide = (decision: Decision) => action.run(async () => {
    await call("decide", { itemId: item.id, decision });
    await onDecided();
    setMode("view");
  });
  const byHand = mode === "by_hand" || (undecided && !proposal);
  const flipsToRecord = proposal?.verdict === "no_change";

  const writer = (label: string) => (
    <>
      <Field label={label}>{(id) => <Textarea id={id} value={text} dir="auto" minimumRows={2} onChange={(event) => setText(event.currentTarget.value)} />}</Field>
      {text.trim() !== "" && <FitNote text={text} limit={item.limit} rate={rate} />}
    </>
  );

  return (
    <article className="pickup" data-status={item.status} aria-label={item.lineId}>
      <header className="row wrap spread">
        <div className="row wrap"><strong>{item.lineId}</strong><span dir="auto">{item.speaker}</span>{item.limit && <span className="hint">{copy.changes.limit} {copy.common.seconds(item.limit)}</span>}</div>
        {item.carriedInto ? <span className="hint">{copy.changes.carried(/CS-\d+$/.exec(item.carriedInto)?.[0] ?? "")}</span> : <StatusChip status={item.status} />}
      </header>
      <div className="pickup-body">
        <dl className="texts">
          <dt>{copy.changes.before}</dt><dd><Diff parts={diff.before} side="before" /></dd>
          <dt>{copy.changes.after}</dt><dd><Diff parts={diff.after} side="after" /></dd>
          <dt>{item.approvedText && !undecided ? copy.changes.approvedText : copy.changes.current}</dt>
          <dd dir="auto" className="script">{item.approvedText && !undecided ? item.approvedText : item.currentText}</dd>
        </dl>
        <div className="decision">
          {!item.wasRecorded && <p className="hint">{copy.changes.unrecorded}</p>}
          {!undecided && item.verdict && (
            <>
              <p><VerdictLabel verdict={item.verdict} /></p>
              {item.decidedByName && <p className="hint">{copy.changes.decided(item.decidedByName)}</p>}
              {item.overruleReason && <p className="hint" dir="auto">{item.overruleReason}</p>}
              {item.status === "approved" && canReview && mode === "view" && (
                <Button spacing="compact" appearance="subtle" onClick={() => { setText(item.approvedText ?? ""); setVerdict("re_record"); setMode("by_hand"); }}>{copy.changes.reopen}</Button>
              )}
            </>
          )}
          {undecided && proposal && mode === "view" && (
            <>
              <p><VerdictLabel verdict={proposal.verdict} /></p>
              <p dir="auto">{proposal.reason}</p>
              {proposal.draft && <><p className="draft-text script" dir="auto">{proposal.draft}</p><FitNote text={proposal.draft} limit={item.limit} rate={rate} /></>}
              <p className="hint">{copy.changes.source[proposal.source]}</p>
              {canReview && (
                <div className="row wrap">
                  <Button appearance="primary" spacing="compact" isLoading={action.busy} isDisabled={proposal.draft !== null && tooLong(proposal.draft)} onClick={() => void decide({ how: "approve" })}>{copy.changes.approve}</Button>
                  {proposal.draft !== null && <Button spacing="compact" onClick={() => { setText(proposal.draft ?? ""); setMode("edit"); }}>{copy.changes.edit}</Button>}
                  <Button spacing="compact" appearance="subtle" onClick={() => { setText(item.currentText); setMode("overrule"); }}>{copy.changes.overrule}</Button>
                </div>
              )}
            </>
          )}
          {canReview && mode === "edit" && (
            <>
              {writer(copy.changes.newText)}
              <div className="row wrap">
                <Button appearance="primary" spacing="compact" isLoading={action.busy} isDisabled={text.trim() === "" || tooLong(text)} onClick={() => void decide({ how: "edit", text })}>{copy.changes.approveEdit}</Button>
                <Button spacing="compact" appearance="subtle" onClick={() => setMode("view")}>{copy.common.cancel}</Button>
              </div>
            </>
          )}
          {canReview && proposal && mode === "overrule" && (
            <>
              <p><VerdictLabel verdict={flipsToRecord ? "re_record" : "no_change"} /></p>
              <Field label={copy.changes.reason}>{(id) => <Textfield id={id} value={reason} autoFocus onChange={(event) => setReason(event.currentTarget.value)} />}</Field>
              {flipsToRecord && writer(copy.changes.newText)}
              <div className="row wrap">
                <Button
                  appearance="primary" spacing="compact" isLoading={action.busy} isDisabled={reason.trim() === "" || (flipsToRecord && (text.trim() === "" || tooLong(text)))}
                  onClick={() => void decide({ how: "overrule", reason, text: flipsToRecord ? text : null })}
                >{copy.changes.overrule}</Button>
                <Button spacing="compact" appearance="subtle" onClick={() => setMode("view")}>{copy.common.cancel}</Button>
              </div>
            </>
          )}
          {canReview && byHand && (
            <>
              <fieldset className="choices">
                <legend>{copy.changes.byHand}</legend>
                {(["re_record", "no_change"] as const).map((choice) => (
                  <label key={choice} className="check"><input type="radio" name={item.id} checked={verdict === choice} onChange={() => setVerdict(choice)} /> {copy.changes.verdict[choice]}</label>
                ))}
              </fieldset>
              {verdict === "re_record" && writer(copy.changes.newText)}
              <div className="row wrap">
                <Button
                  appearance="primary" spacing="compact" isLoading={action.busy} isDisabled={verdict === "re_record" && (text.trim() === "" || tooLong(text))}
                  onClick={() => void decide({ how: "by_hand", verdict, text: verdict === "re_record" ? text : null })}
                >{copy.changes.approve}</Button>
                {mode === "by_hand" && <Button spacing="compact" appearance="subtle" onClick={() => setMode("view")}>{copy.common.cancel}</Button>}
              </div>
            </>
          )}
          {undecided && !canReview && !proposal && <StatusChip status="needs_verdict" />}
          {action.error && <Failure message={action.error} />}
        </div>
      </div>
    </article>
  );
}
