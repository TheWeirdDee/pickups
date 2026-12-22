import { useEffect, useState } from "react";
import Button from "@atlaskit/button/new";
import Heading from "@atlaskit/heading";
import type { LanguageConfig } from "../../../../src/core/types";
import type { ChangeSetView } from "../../../../src/shared/api";
import { changeSetCost } from "../../../../src/core/cost";
import { copy } from "../content/copy";
import { call, host } from "../lib/bridge";
import { date, download, moneyList } from "../lib/format";
import { useProduction } from "../lib/production";
import { Go, useRouter } from "../lib/router";
import { useLoad } from "../lib/useLoad";
import { PickupReview } from "../components/PickupReview";
import { ProjectPicker, SpacePicker } from "../components/TargetPicker";
import { pickupRows, pickupSheet, sheetName, useSend } from "../components/useSend";
import { Busy, Empty, Failure, Note, Skeleton, useAction } from "../components/ui";

export function ChangeSets() {
  const { production, changeSets } = useProduction();
  if (changeSets.length === 0) return <Empty>{copy.changes.empty}</Empty>;
  const head = copy.changes.columns;
  return (
    <div className="scroll">
      <table>
        <thead><tr><th>{head.set}</th><th>{head.when}</th><th>{head.by}</th><th className="num">{head.lines}</th><th className="num">{head.affected}</th><th className="num">{head.open}</th><th className="num">{head.cost}</th><th className="num">{head.confirmed}</th></tr></thead>
        <tbody>
          {changeSets.map((set) => (
            <tr key={set.id}>
              <td><Go to={["p", production.id, "change", set.id]} className="link strong">{copy.changes.title(set.number)}</Go></td>
              <td>{date(set.createdAt)}</td><td>{set.createdBy.name}</td><td className="num">{set.lines}</td><td className="num">{set.languageLines}</td>
              <td className="num">{set.open}</td><td className="num">{moneyList(set.cost.everything.totals)}</td><td className="num">{moneyList(set.cost.confirmed.totals)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ChangeSetPage({ changeSetId, code }: { changeSetId: string; code?: string }) {
  const { production, reload } = useProduction();
  const { go } = useRouter();
  const loaded = useLoad(() => call("getChangeSet", { changeSetId }), changeSetId);
  const [rovo, setRovo] = useState<boolean | null>(null);
  const { data } = loaded;
  const [opened, setOpened] = useState<string | null>(null);
  useEffect(() => { void host.rovoAvailable().then(setRovo); }, []);

  // Proposals from Rovo Chat arrive while the page is open, so rows without one are refreshed.
  const waiting = data?.items.some((item) => item.status === "needs_verdict" && !item.proposal && !item.carriedInto) ?? false;
  const refresh = loaded.reload;
  useEffect(() => {
    if (!waiting || rovo !== true) return;
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
    return () => clearInterval(timer);
  }, [waiting, rovo, refresh]);

  // The language opened first stays open after its last line is decided.
  const first = production.languages.find((language) =>
    data?.items.some((item) => item.code === language.code && item.status === "needs_verdict" && !item.carriedInto))?.code ?? null;
  useEffect(() => { setOpened((current) => current ?? first); }, [first]);

  if (loaded.error && !data) return <Failure message={loaded.error} retry={() => void loaded.reload()} />;
  if (!data) return <Skeleton />;
  const { changeSet, items } = data;
  const cost = changeSetCost(items, production.languages);
  const band = copy.changes.band;
  const waitingIn = (language: string) => items.filter((item) => item.code === language && item.status === "needs_verdict" && !item.carriedInto).length;
  const active = production.languages.find((language) => language.code === (code ?? opened))
    ?? production.languages.find((language) => waitingIn(language.code) > 0) ?? production.languages[0];
  const others = changeSet.changes.filter((change) => change.kind !== "edited");
  const update = async () => { await Promise.all([loaded.reload(), reload()]); };

  return (
    <>
      <div className="row wrap spread">
        <Heading as="h2" size="medium">{copy.changes.title(changeSet.number)}</Heading>
        <span className="hint">{copy.changes.by(changeSet.createdBy.name, date(changeSet.createdAt))}</span>
      </div>
      <dl className="figures band">
        <div><dt>{band.lines}</dt><dd>{changeSet.changes.length}</dd></div>
        <div><dt>{band.affected}</dt><dd>{items.length}</dd></div>
        <div><dt>{band.everything}</dt><dd>{moneyList(cost.everything.totals)}</dd></div>
        <div><dt>{band.confirmed}</dt><dd>{moneyList(cost.confirmed.totals.length > 0 ? cost.confirmed.totals : cost.everything.totals.map(({ currency }) => ({ currency, amount: "0.00" })))}</dd></div>
        <div><dt>{band.saved}</dt><dd className="saved">{moneyList(cost.saved)}</dd></div>
      </dl>
      {others.length > 0 && (
        <details className="panel">
          <summary>{copy.changes.otherChanges} ({others.length})</summary>
          <ul>{others.map((change) => (
            <li key={change.id} dir="auto">
              <strong>{change.lineId}</strong> {change.kind === "added" ? copy.changes.added : copy.changes.removedLine}: {change.after || change.before}
              {change.recordedIn > 0 && <span className="hint"> {copy.changes.recordedIn(change.recordedIn)}</span>}
            </li>
          ))}</ul>
        </details>
      )}
      <div className="tabs" role="tablist">
        {production.languages.map((language) => (
          <button key={language.code} type="button" role="tab" aria-selected={language.code === active?.code} onClick={() => go("p", production.id, "change", changeSet.id, language.code)}>
            {language.name} {waitingIn(language.code) > 0 && <span className="count">{waitingIn(language.code)}</span>}
          </button>
        ))}
      </div>
      {active && <LanguageTab key={active.code} view={data} language={active} rovo={rovo} onChange={update} />}
    </>
  );
}

function LanguageTab({ view, language, rovo, onChange }: { view: ChangeSetView; language: LanguageConfig; rovo: boolean | null; onChange: () => Promise<void> }) {
  const { production, reload } = useProduction();
  const { changeSet } = view;
  const { progress, send } = useSend(production);
  const action = useAction();
  const [choosing, setChoosing] = useState(false);
  const [jira, setJira] = useState(production.jira);
  const [confluence, setConfluence] = useState(production.confluence);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const items = view.items.filter((item) => item.code === language.code);
  const live = items.filter((item) => item.carriedInto === null);
  const undecided = live.filter((item) => item.status === "needs_verdict");
  const pickups = pickupRows(items, language.code);
  const sent = changeSet.sends[language.code];
  const finished = Boolean(sent?.finishedAt) && pickups.every((item) => item.jiraIssueKey !== null);
  const canReview = view.canReview[language.code] ?? false;
  const nothingRecorded = live.length > 0 && live.every((item) => !item.wasRecorded);

  const ask = async () => {
    const text = copy.changes.prompt(changeSet.id, language.name);
    // Atlassian does not always report a chat that stayed closed, so the request is shown either way.
    setPrompt(text);
    await host.askAgent(text).catch((error: unknown) => { console.error("askAgent", error); });
  };
  const run = () => action.run(async () => {
    await send(changeSet, language, view.items);
    await onChange();
  });
  const start = () => {
    if (production.jira && production.confluence) void run();
    else setChoosing(true);
  };
  const saveTargets = () => action.run(async () => {
    await call("saveSettings", {
      productionId: production.id,
      settings: {
        name: production.name, budget: production.budget, jira, confluence,
        rates: Object.fromEntries(production.languages.map((entry) => [entry.code, entry.charactersPerSecond])),
      },
    });
    await reload();
    setChoosing(false);
    await send(changeSet, language, view.items);
    await onChange();
  });

  if (items.length === 0) return <Empty>{copy.changes.noLines(language.name)}</Empty>;
  return (
    <div role="tabpanel" aria-label={language.name}>
      {nothingRecorded && <Note>{undecided.length > 0 ? copy.changes.pendingNothing(language.name) : copy.changes.nothing(language.name)}</Note>}
      {rovo === false && undecided.length > 0 && <Note>{copy.changes.noRovo}</Note>}
      {!canReview && <Note>{copy.changes.notReviewer}</Note>}
      {finished && sent ? (
        <div className="sent">
          <p>{sent.parentKey && copy.changes.sent(pickups.length, sent.parentKey)}</p>
          {!sent.spreadsheetAttached && <p>{copy.changes.unattached}</p>}
          <div className="row wrap">
            {sent.parentKey && <Button onClick={() => void host.openLink(`/browse/${sent.parentKey}`)}>{copy.changes.links.jira} {sent.parentKey}</Button>}
            {sent.pageUrl && <Button onClick={() => void host.openLink(sent.pageUrl ?? "")}>{copy.changes.links.page}</Button>}
            <Button onClick={() => void action.run(async () => download(sheetName(production, language, changeSet.number), await pickupSheet(production, language.code, pickups)))}>{copy.changes.links.sheet}</Button>
          </div>
        </div>
      ) : (
        <div className="row wrap actions">
          {undecided.length > 0 && rovo && <Button onClick={() => void ask()}>{copy.changes.ask}</Button>}
          {undecided.length > 0 && canReview && (
            <Button
              isDisabled={action.busy || !undecided.some((item) => item.proposal)}
              onClick={() => void action.run(async () => {
                const { approved } = await call("approveFitting", { changeSetId: changeSet.id, code: language.code });
                setNotice(copy.changes.approvedCount(approved));
                await onChange();
              })}
            >{copy.changes.approveAll}</Button>
          )}
          {(pickups.length > 0 || undecided.some((item) => item.wasRecorded)) && canReview && (
            <Button appearance="primary" isLoading={action.busy} isDisabled={undecided.length > 0} onClick={start}>{copy.changes.send(language.name)}</Button>
          )}
          {undecided.length > 0 && <span className="hint">{copy.changes.needVerdicts(undecided.length)}</span>}
          {undecided.length === 0 && pickups.length === 0 && !nothingRecorded && <span className="hint">{copy.changes.noStudio(language.name)}</span>}
        </div>
      )}
      {notice && <p className="hint" role="status">{notice}</p>}
      {prompt && undecided.some((item) => !item.proposal) && <Note><p>{copy.changes.copyPrompt}</p><code>{prompt}</code></Note>}
      {choosing && (
        <section className="panel">
          <Heading as="h3" size="small">{copy.changes.choose}</Heading>
          <div className="row two"><ProjectPicker value={jira} onChange={setJira} /><SpacePicker value={confluence} onChange={setConfluence} /></div>
          <div className="row">
            <Button appearance="primary" isLoading={action.busy} isDisabled={!jira || !confluence} onClick={() => void saveTargets()}>{copy.changes.saveTarget}</Button>
            <Button appearance="subtle" onClick={() => setChoosing(false)}>{copy.common.cancel}</Button>
          </div>
        </section>
      )}
      {progress && progress.error === null && <Busy>{copy.changes.sending(progress.created, progress.total)}</Busy>}
      {progress && progress.error !== null && <Failure message={`${copy.changes.partial(progress.created, progress.total)} ${progress.error}`} retry={() => void run()} />}
      {action.error && <Failure message={action.error} />}
      {items.map((item) => (
        <PickupReview key={`${item.id}.${item.proposal?.id ?? ""}`} item={item} rate={view.rates[language.code] ?? null} canReview={canReview} onDecided={onChange} />
      ))}
    </div>
  );
}
