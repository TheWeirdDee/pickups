import type { Impact } from "../../../../src/core/changes";
import { copy } from "../content/copy";
import { moneyList, names } from "../lib/format";
import { useProduction } from "../lib/production";
import { Go } from "../lib/router";

/** What saving would touch and cost, live. */
export function ImpactStrip({ impact, draft }: { impact: Impact; draft?: boolean }) {
  const { production } = useProduction();
  const { recorded, unrecorded, cost, lines } = impact;
  return (
    <div className="impact" role="status" aria-live="polite">
      <p>{draft ? copy.editor.draftTouches(lines) : copy.editor.touches(lines)}</p>
      {recorded.length === 0 ? <p>{copy.editor.nothing}</p> : (
        <>
          <p>{copy.editor.recorded(recorded.length, impact.totalLanguages, names(recorded, production.languages), lines)}</p>
          {impact.hasRates
            ? cost.totals.length > 0 && <p className="amount">{copy.editor.cost(moneyList(cost.totals))}</p>
            : <p><Go to={["p", production.id, "rates"]}>{copy.editor.noCard}</Go></p>}
          {impact.hasRates && cost.withoutRate.length > 0 && <p>{copy.editor.noRate(names(cost.withoutRate, production.languages))}</p>}
        </>
      )}
      {unrecorded.length > 0 && recorded.length > 0 && <p>{copy.editor.unrecorded(unrecorded.length)}</p>}
    </div>
  );
}
