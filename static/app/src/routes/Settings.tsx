import { useState } from "react";
import Button from "@atlaskit/button/new";
import Heading from "@atlaskit/heading";
import Textfield from "@atlaskit/textfield";
import type { ColumnRole, SheetLayout } from "../../../../src/core/types";
import { isDecimal } from "../../../../src/core/decimal";
import { copy } from "../content/copy";
import { call } from "../lib/bridge";
import { useProduction } from "../lib/production";
import { useRouter } from "../lib/router";
import { ColumnMapping, mappingProblem, roleName } from "../components/mapping";
import { PagePicker, ProjectPicker, SpacePicker } from "../components/TargetPicker";
import { Busy, Failure, Field, Note, useAction } from "../components/ui";

export function Settings() {
  const { production, externalItems, reload } = useProduction();
  const { go } = useRouter();
  const saving = useAction();
  const locking = useAction();
  const removing = useAction();
  const [saved, setSaved] = useState(false);
  const [name, setName] = useState(production.name);
  const [jira, setJira] = useState(production.jira);
  const [confluence, setConfluence] = useState(production.confluence);
  const [amount, setAmount] = useState(production.budget?.amount ?? "");
  const [currency, setCurrency] = useState(production.budget?.currency ?? production.languages.find((language) => language.rate)?.rate?.currency ?? "");
  const [rates, setRates] = useState<Record<string, string>>(() => Object.fromEntries(production.languages.map((language) => [language.code, language.charactersPerSecond ?? ""])));
  const [confirm, setConfirm] = useState("");
  const [left, setLeft] = useState<number | null>(null);

  const badName = name.trim() === "";
  const badAmount = amount.trim() !== "" && !isDecimal(amount);
  const badCurrency = amount.trim() !== "" && !/^[A-Za-z]{3}$/.test(currency.trim());
  const badRate = (value: string) => value.trim() !== "" && (!isDecimal(value) || /^0+(\.0+)?$/.test(value.trim()));
  const invalid = badName || badAmount || badCurrency || Object.values(rates).some(badRate);

  const save = () => saving.run(async () => {
    await call("saveSettings", {
      productionId: production.id,
      settings: {
        name, jira, confluence,
        budget: amount.trim() === "" ? null : { amount: amount.trim(), currency: currency.trim().toUpperCase() },
        rates: Object.fromEntries(Object.entries(rates).map(([code, value]) => [code, value.trim() || null])),
      },
    });
    await reload();
    setSaved(true);
  });
  const remove = () => removing.run(async () => {
    try {
      for (;;) {
        const step = await call("removeStep", { productionId: production.id });
        if (step.done) break;
        setLeft(step.remaining);
      }
      go();
    } finally {
      setLeft(null);
    }
  });

  return (
    <div className="settings" onChange={() => setSaved(false)}>
      <section className="panel">
        <Field label={copy.settings.name} error={badName ? copy.settings.badName : null}>
          {(id) => <Textfield id={id} value={name} isInvalid={badName} onChange={(event) => setName(event.currentTarget.value)} />}
        </Field>
        <ProjectPicker value={jira} onChange={(value) => { setJira(value); setSaved(false); }} />
        <SpacePicker value={confluence} onChange={(value) => { setConfluence(value); setSaved(false); }} />
        {confluence && <PagePicker space={confluence} onChange={(value) => { setConfluence(value); setSaved(false); }} />}
        <div className="row two">
          <Field label={copy.settings.budget} error={badAmount ? copy.settings.badAmount : null}>
            {(id) => <Textfield id={id} value={amount} inputMode="decimal" isInvalid={badAmount} onChange={(event) => setAmount(event.currentTarget.value)} />}
          </Field>
          <Field label={copy.settings.currency} error={badCurrency ? copy.settings.badCurrency : null}>
            {(id) => <Textfield id={id} value={currency} maxLength={3} isInvalid={badCurrency} onChange={(event) => setCurrency(event.currentTarget.value.toUpperCase())} />}
          </Field>
        </div>
        <fieldset>
          <legend>{copy.settings.rate}</legend>
          <div className="rate-grid">
            {production.languages.map((language) => (
              <Field key={language.code} label={language.name} error={badRate(rates[language.code] ?? "") ? copy.settings.badRate : null}>
                {(id) => <Textfield id={id} value={rates[language.code] ?? ""} placeholder={copy.settings.rateAuto} inputMode="decimal" onChange={(event) => { const { value } = event.currentTarget; setRates((current) => ({ ...current, [language.code]: value })); }} />}
              </Field>
            ))}
          </div>
        </fieldset>
        {saving.error && <Failure message={saving.error} />}
        <div className="row"><Button appearance="primary" isLoading={saving.busy} isDisabled={invalid} onClick={() => void save()}>{copy.common.save}</Button>{saved && <span className="hint" role="status">{copy.common.saved}</span>}</div>
      </section>
      <LayoutPanel />
      {production.lock && (
        <section className="panel">
          <Heading as="h2" size="small">{copy.settings.lock}</Heading>
          <p>{copy.settings.unlockBody}</p>
          {locking.error && <Failure message={locking.error} />}
          <Button isLoading={locking.busy} onClick={() => void locking.run(async () => { await call("unlockMaster", { productionId: production.id }); await reload(); })}>{copy.settings.unlock}</Button>
        </section>
      )}
      <section className="panel">
        <Heading as="h2" size="small">{production.practice ? copy.settings.practice : copy.settings.remove}</Heading>
        <p>{production.practice ? copy.settings.practiceBody(externalItems.parents, externalItems.subtasks, externalItems.pages) : copy.settings.removeBody}</p>
        {!production.practice && (
          <Field label={copy.settings.typeName(production.name)}>{(id) => <Textfield id={id} value={confirm} onChange={(event) => setConfirm(event.currentTarget.value)} />}</Field>
        )}
        {left !== null && <Busy>{copy.home.removing(left)}</Busy>}
        {removing.error && <Failure message={removing.error} />}
        <Button appearance="danger" isLoading={removing.busy} isDisabled={!production.practice && confirm !== production.name} onClick={() => void remove()}>
          {production.practice ? copy.home.unload : copy.settings.remove}
        </Button>
      </section>
    </div>
  );
}

function LayoutPanel() {
  const { production, reload } = useProduction();
  const { layout } = production;
  const action = useAction();
  const [roles, setRoles] = useState<ColumnRole[] | null>(null);
  const columns = [...layout.columns].sort((a, b) => a.index - b.index);
  const problem = roles ? mappingProblem(roles) : null;
  // The mapping control reads a sheet, so the stored headers are shown as one.
  const sheet = { name: layout.sheetName, rows: [columns.map((column) => column.header)], widths: [], merges: [], rightToLeft: layout.rightToLeft, styles: {}, heights: {} };
  const save = () => action.run(async () => {
    if (!roles) return;
    const next: SheetLayout = { ...layout, columns: columns.map((column, index) => ({ ...column, role: roles[index] ?? column.role })) };
    await call("saveLayout", { productionId: production.id, layout: next });
    await reload();
    setRoles(null);
  });
  return (
    <section className="panel">
      <Heading as="h2" size="small">{copy.settings.layout}</Heading>
      {roles ? (
        <>
          <ColumnMapping sheet={sheet} headerRow={0} roles={roles} onChange={setRoles} />
          {problem && <Note tone="warning">{problem}</Note>}
          {action.error && <Failure message={action.error} />}
          <div className="row"><Button appearance="primary" isLoading={action.busy} isDisabled={problem !== null} onClick={() => void save()}>{copy.common.save}</Button><Button appearance="subtle" onClick={() => setRoles(null)}>{copy.common.cancel}</Button></div>
        </>
      ) : (
        <>
          <ol className="layout-list">{columns.map((column) => <li key={column.index}><strong dir="auto">{column.header}</strong> <span className="hint">{roleName(column.role)}</span></li>)}</ol>
          <Button onClick={() => setRoles(columns.map((column) => column.role))}>{copy.settings.remap}</Button>
        </>
      )}
    </section>
  );
}
