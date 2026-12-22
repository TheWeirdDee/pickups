import { useState } from "react";
import Button from "@atlaskit/button/new";
import Heading from "@atlaskit/heading";
import Lozenge from "@atlaskit/lozenge";
import type { SyncCell } from "../../../../src/core/sync";
import { overBudget } from "../../../../src/core/sync";
import { toMoney } from "../../../../src/core/decimal";
import { copy } from "../content/copy";
import { call, host } from "../lib/bridge";
import { download, fileName, money, moneyList } from "../lib/format";
import { useProduction } from "../lib/production";
import { Go } from "../lib/router";
import { useLoad } from "../lib/useLoad";
import { Empty, Failure, Note, Skeleton, useAction } from "../components/ui";
import { writeTable } from "../xlsx/write";

const TONE = { not_affected: "default", awaiting: "moved", with_studio: "inprogress", in_step: "success" } as const;

function cellText(cell: SyncCell): string {
  if (cell.state === "awaiting" || cell.state === "with_studio") return copy.sync.cells[cell.state](cell.count);
  return copy.sync.cells[cell.state];
}

export function Sync() {
  const { production } = useProduction();
  const loaded = useLoad(() => call("getSync", { productionId: production.id }), production.id);
  const action = useAction();
  const [report, setReport] = useState<string | null>(null);
  if (loaded.error && !loaded.data) return <Failure message={loaded.error} retry={() => void loaded.reload()} />;
  if (!loaded.data) return <Skeleton />;
  const { changeSets, matrix } = loaded.data;
  if (changeSets.length === 0) return <Empty>{copy.sync.empty}</Empty>;
  const headline = copy.sync.headline(matrix.inStep, matrix.rows.length);
  const nameOf = (code: string) => production.languages.find((language) => language.code === code)?.name ?? code;
  const { budget } = production;
  const spent = budget ? (matrix.spent.find((total) => total.currency === budget.currency) ?? { currency: budget.currency, amount: "0.00" }) : null;
  const elsewhere = budget ? matrix.spent.filter((total) => total.currency !== budget.currency) : [];
  const over = budget && spent ? overBudget(spent.amount, budget.amount) : 0n;

  const save = () => action.run(async () => {
    const headers = [copy.sync.language, ...changeSets.map((set) => copy.changes.title(set.number)), copy.sync.cost];
    const rows = matrix.rows.map((row) => [nameOf(row.code), ...row.cells.map(cellText), row.cost ? money(row.cost) : ""]);
    download(fileName(production.name, "sync report"), await writeTable("Sync report", headers, [...rows, [], [headline]]));
  });

  return (
    <>
      <div className={matrix.inStep === matrix.rows.length ? "headline-block done" : "headline-block"}><Heading as="h2" size="large">{headline}</Heading></div>
      <div className="scroll">
        <table className="sync">
          <thead><tr><th>{copy.sync.language}</th>{changeSets.map((set) => <th key={set.id}><Go to={["p", production.id, "change", set.id]}>{copy.changes.title(set.number)}</Go></th>)}<th className="num">{copy.sync.cost}</th></tr></thead>
          <tbody>
            {matrix.rows.map((row) => (
              <tr key={row.code}>
                <td><Go to={["p", production.id, "language", row.code]} className="link strong">{nameOf(row.code)}</Go></td>
                {row.cells.map((cell, index) => <td key={changeSets[index]?.id ?? index}><Lozenge appearance={TONE[cell.state]}>{cellText(cell)}</Lozenge></td>)}
                <td className="num">{row.cost ? money(row.cost) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        {budget && spent ? copy.sync.budget(money(spent), money(budget)) : copy.sync.total(moneyList(matrix.spent))}
        {elsewhere.length > 0 && ` ${copy.sync.total(moneyList(elsewhere))}`}
      </p>
      {budget && over > 0n && <Note tone="warning">{copy.sync.over(money({ currency: budget.currency, amount: toMoney(over) }))}</Note>}
      {action.error && <Failure message={action.error} />}
      <div className="row wrap">
        <Button onClick={() => void save()}>{copy.sync.download}</Button>
        <Button isLoading={action.busy} onClick={() => void action.run(async () => setReport((await call("writeSyncReport", { productionId: production.id })).url))}>{copy.sync.write}</Button>
        {report && <span role="status">{copy.sync.written} <Button spacing="compact" appearance="subtle" onClick={() => void host.openLink(report)}>{copy.sync.see}</Button></span>}
      </div>
    </>
  );
}
