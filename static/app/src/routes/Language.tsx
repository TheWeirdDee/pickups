import { useState } from "react";
import Button from "@atlaskit/button/new";
import Heading from "@atlaskit/heading";
import type { ReviewItem } from "../../../../src/shared/api";
import { copy } from "../content/copy";
import { call, host } from "../lib/bridge";
import { download } from "../lib/format";
import { useProduction } from "../lib/production";
import { Go, pathOf } from "../lib/router";
import { useLoad } from "../lib/useLoad";
import { pickupRows, pickupSheet, sheetName } from "../components/useSend";
import { Empty, Failure, Note, Skeleton, StatusChip, useAction } from "../components/ui";

export function Languages() {
  const { production } = useProduction();
  return (
    <>
      <p>{copy.language.pick}</p>
      <ul className="plain">
        {production.languages.map((language) => (
          <li key={language.code}><Go to={["p", production.id, "language", language.code]} className="link strong">{language.name}</Go> <span className="hint">{language.team?.name}</span></li>
        ))}
      </ul>
    </>
  );
}

const PER_CALL = 10;

/** One language's whole picture, for the studio. */
export function LanguagePage({ code }: { code: string }) {
  const { production, reload } = useProduction();
  const loaded = useLoad(() => call("getLanguage", { productionId: production.id, code }), `${production.id}.${code}`);
  const action = useAction();
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const language = production.languages.find((entry) => entry.code === code);
  if (!language) return <Failure message={copy.common.failed} />;
  if (loaded.error && !loaded.data) return <Failure message={loaded.error} retry={() => void loaded.reload()} />;
  if (!loaded.data) return <Skeleton />;
  const { groups, inStep } = loaded.data;

  const mark = (items: ReviewItem[]) => action.run(async () => {
    const stuck: string[] = [];
    for (let start = 0; start < items.length; start += PER_CALL) {
      const { notClosed } = await call("markRecorded", { productionId: production.id, code, itemIds: items.slice(start, start + PER_CALL).map((item) => item.id) });
      stuck.push(...notClosed);
    }
    setNotice(stuck.length > 0 ? copy.language.notClosed(stuck.join(", ")) : null);
    await Promise.all([loaded.reload(), reload()]);
  });
  const columns = copy.language.columns;

  return (
    <>
      <div className="row wrap spread">
        <div>
          <Heading as="h2" size="medium">{language.name}</Heading>
          <p className="hint">{language.team ? copy.language.team(language.team.name) : copy.language.noTeam}{language.lead && `. ${copy.language.lead(language.lead.name)}`}</p>
        </div>
        <Button onClick={() => void action.run(async () => {
          await navigator.clipboard.writeText(await host.pageLink(pathOf("p", production.id, "language", code)));
          setCopied(true);
        })}>{copied ? copy.language.copied : copy.language.share}</Button>
      </div>
      {action.error && <Failure message={action.error} />}
      {notice && <Note tone="warning">{notice}</Note>}
      {groups.length === 0 && (inStep
        ? <Empty>{copy.language.inStep(language.name)}</Empty>
        : <Note tone="warning">{copy.language.behind(language.name)}</Note>)}
      {groups.map(({ changeSet, items, send }) => {
        const pickups = pickupRows(items, code);
        return (
          <section key={changeSet.id} className="panel">
            <div className="row wrap spread">
              <Heading as="h3" size="small"><Go to={["p", production.id, "change", changeSet.id, code]}>{copy.changes.title(changeSet.number)}</Go></Heading>
              <div className="row wrap">
                {send?.parentKey && <Button spacing="compact" onClick={() => void host.openLink(`/browse/${send.parentKey}`)}>{copy.changes.links.jira} {send.parentKey}</Button>}
                {send?.pageUrl && <Button spacing="compact" onClick={() => void host.openLink(send.pageUrl ?? "")}>{copy.changes.links.page}</Button>}
                {pickups.length > 0 && (
                  <>
                    <Button spacing="compact" onClick={() => void action.run(async () => download(sheetName(production, language, changeSet.number), await pickupSheet(production, code, pickups)))}>{copy.changes.links.sheet}</Button>
                    <Button spacing="compact" appearance="primary" isLoading={action.busy} onClick={() => void mark(pickups)}>{copy.language.markAll}</Button>
                  </>
                )}
              </div>
            </div>
            <div className="scroll">
              <table>
                <thead><tr><th>{columns.id}</th><th>{columns.speaker}</th><th>{columns.text}</th><th>{columns.limit}</th><th>{columns.note}</th><th>{columns.state}</th><th><span className="hidden">{copy.language.mark}</span></th></tr></thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td>{item.lineId}</td><td dir="auto">{item.speaker}</td>
                      <td dir="auto" className="script">{item.approvedText ?? <span className="hint">{copy.language.awaiting}</span>}</td>
                      <td>{item.limit && copy.common.seconds(item.limit)}</td><td dir="auto">{item.notes}</td>
                      <td>
                        <StatusChip status={item.status} />
                        {item.jiraMissing && (
                          <p className="hint">{copy.language.deleted}{" "}
                            <Button spacing="compact" onClick={() => void action.run(async () => { await call("recreateSubtask", { itemId: item.id }); await loaded.reload(); })}>{copy.language.recreate}</Button>
                          </p>
                        )}
                      </td>
                      <td>
                        {item.status === "needs_verdict"
                          ? <Go to={["p", production.id, "change", changeSet.id, code]}>{copy.language.review}</Go>
                          : <Button spacing="compact" isDisabled={action.busy} onClick={() => void mark([item])}>{copy.language.mark}</Button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </>
  );
}
