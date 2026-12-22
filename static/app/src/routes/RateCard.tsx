import { useRef, useState } from "react";
import Button from "@atlaskit/button/new";
import Lozenge from "@atlaskit/lozenge";
import Textfield from "@atlaskit/textfield";
import type { Rate } from "../../../../src/core/types";
import { isDecimal } from "../../../../src/core/decimal";
import { copy } from "../content/copy";
import { call } from "../lib/bridge";
import { useProduction } from "../lib/production";
import { Failure, Note, useAction } from "../components/ui";
import { readFile } from "../xlsx/read";

type Fields = Record<keyof Rate, string>;
const BLANK: Fields = { currency: "", perLine: "", sessionMinimum: "", perWord: "" };
const AMOUNTS = ["perLine", "sessionMinimum", "perWord"] as const;

function rateOf(fields: Fields): Rate | null {
  if (Object.values(fields).every((value) => value.trim() === "")) return null;
  return {
    currency: fields.currency.trim().toUpperCase(), perLine: fields.perLine.trim() || "0",
    sessionMinimum: fields.sessionMinimum.trim() || "0", perWord: fields.perWord.trim() || "0",
  };
}

export function RateCard() {
  const { production, reload } = useProduction();
  const action = useAction();
  const input = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [cards, setCards] = useState<Record<string, Fields>>(() =>
    Object.fromEntries(production.languages.map((language) => [language.code, language.rate ? { ...language.rate } : BLANK])));
  const set = (code: string, field: keyof Rate, value: string) => {
    setNotice(null);
    setCards((current) => ({ ...current, [code]: { ...(current[code] ?? BLANK), [field]: value } }));
  };
  const badAmount = (value: string) => value.trim() !== "" && !isDecimal(value);
  const badCurrency = (fields: Fields) => rateOf(fields) !== null && !/^[A-Za-z]{3}$/.test(fields.currency.trim());
  const invalid = Object.values(cards).some((fields) => badCurrency(fields) || AMOUNTS.some((field) => badAmount(fields[field])));

  const readRates = (file: File) => action.run(async () => {
    const sheets = await readFile(file.name, await file.arrayBuffer()).catch(() => []);
    let found = 0;
    const next = { ...cards };
    for (const { rows } of sheets) {
      const at = rows.findIndex((row) => row.some((cell) => /language/i.test(cell)) && row.some((cell) => /line/i.test(cell)));
      const header = rows[at] ?? [];
      const column = (pattern: RegExp) => header.findIndex((cell) => pattern.test(cell));
      const columns = { language: column(/language/i), currency: column(/currency/i), perLine: column(/line/i), sessionMinimum: column(/minimum|session/i), perWord: column(/word/i) };
      for (const row of at < 0 ? [] : rows.slice(at + 1)) {
        const label = (row[columns.language] ?? "").trim().toLowerCase();
        const language = production.languages.find((entry) => entry.code === label || entry.name.toLowerCase() === label);
        if (!language) continue;
        const value = (index: number) => (row[index] ?? "").trim();
        const amount = (index: number) => value(index).replace(/[^\d.,]/g, "").replace(/,(?=\d{3}\b)/g, "").replace(",", ".");
        next[language.code] = {
          currency: value(columns.currency).toUpperCase(), perLine: amount(columns.perLine), sessionMinimum: amount(columns.sessionMinimum), perWord: amount(columns.perWord),
        };
        found += 1;
      }
    }
    setCards(next);
    setNotice(found > 0 ? copy.rates.imported(found) : copy.rates.importNone);
  });

  return (
    <>
      <div className="row wrap spread">
        <p>{copy.rates.rule}</p>
        {production.practice && <Lozenge appearance="new">{copy.rates.sample}</Lozenge>}
      </div>
      {production.languages.every((language) => language.rate === null) && <Note>{copy.rates.empty}</Note>}
      <div className="scroll">
        <table className="form-table">
          <thead><tr><th>{copy.rates.columns.language}</th><th>{copy.rates.columns.currency}</th><th>{copy.rates.columns.perLine}</th><th>{copy.rates.columns.minimum}</th><th>{copy.rates.columns.perWord}</th></tr></thead>
          <tbody>
            {production.languages.map((language) => {
              const fields = cards[language.code] ?? BLANK;
              const labels = { perLine: copy.rates.columns.perLine, sessionMinimum: copy.rates.columns.minimum, perWord: copy.rates.columns.perWord };
              return (
                <tr key={language.code}>
                  <td>{language.name}</td>
                  <td>
                    <Textfield aria-label={`${language.name}: ${copy.rates.columns.currency}`} value={fields.currency} maxLength={3} isInvalid={badCurrency(fields)} onChange={(event) => set(language.code, "currency", event.currentTarget.value.toUpperCase())} />
                    {badCurrency(fields) && <p className="field-error">{copy.rates.currency}</p>}
                  </td>
                  {AMOUNTS.map((field) => (
                    <td key={field}>
                      <Textfield aria-label={`${language.name}: ${labels[field]}`} value={fields[field]} inputMode="decimal" isInvalid={badAmount(fields[field])} onChange={(event) => set(language.code, field, event.currentTarget.value)} />
                      {badAmount(fields[field]) && <p className="field-error">{copy.rates.invalid}</p>}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {action.error && <Failure message={action.error} />}
      <div className="row wrap">
        <Button
          appearance="primary" isLoading={action.busy} isDisabled={invalid}
          onClick={() => void action.run(async () => {
            await call("saveRates", { productionId: production.id, rates: Object.fromEntries(Object.entries(cards).map(([code, fields]) => [code, rateOf(fields)])) });
            await reload();
            setNotice(copy.common.saved);
          })}
        >{copy.common.save}</Button>
        <Button onClick={() => input.current?.click()}>{copy.rates.import}</Button>
        <input ref={input} type="file" hidden accept=".xlsx,.csv" onChange={(event) => { const file = event.target.files?.[0]; if (file) void readRates(file); event.target.value = ""; }} />
        {notice && <span className="hint" role="status">{notice}</span>}
      </div>
    </>
  );
}
