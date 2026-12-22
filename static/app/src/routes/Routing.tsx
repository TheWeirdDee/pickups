import { useEffect, useState } from "react";
import Button from "@atlaskit/button/new";
import Select from "@atlaskit/select";
import type { LanguageConfig } from "../../../../src/core/types";
import type { RoutingInput, TeamChoice, TeamsResult } from "../../../../src/shared/api";
import { copy } from "../content/copy";
import { call } from "../lib/bridge";
import { useProduction } from "../lib/production";
import { useLoad } from "../lib/useLoad";
import { PeoplePicker, PersonPicker } from "../components/TargetPicker";
import { Failure, Note, Skeleton, useAction } from "../components/ui";

/** The team whose name contains the language's name. */
function suggest(language: LanguageConfig, teams: readonly TeamChoice[]): { team: TeamChoice; match: string } | null {
  const plain = language.name.replace(/\s*\(.*\)/, "");
  const team = teams.find((entry) => entry.name.toLowerCase().includes(plain.toLowerCase()));
  return team ? { team, match: plain } : null;
}

export function Routing() {
  const { production, reload } = useProduction();
  const loaded = useLoad(() => call("findTeams", {}), "teams");
  if (loaded.error && !loaded.data) return <Failure message={loaded.error} retry={() => void loaded.reload()} />;
  if (!loaded.data) return <Skeleton />;
  return <RoutingForm key={production.id} found={loaded.data} onSaved={reload} />;
}

function RoutingForm({ found, onSaved }: { found: TeamsResult; onSaved: () => Promise<void> }) {
  const { production } = useProduction();
  const action = useAction();
  const [saved, setSaved] = useState(false);
  const [routes, setRoutes] = useState<RoutingInput[]>(() => production.languages.map((language) => {
    const team = language.team ?? suggest(language, found.teams)?.team ?? null;
    return {
      code: language.code, team: team ? { id: team.id, name: team.name } : null, lead: language.lead, reviewers: language.reviewers,
      routingSource: language.team ? language.routingSource : team ? found.source : "by_hand",
    };
  }));
  useEffect(() => { setSaved(false); }, [routes]);
  const change = (code: string, next: Partial<RoutingInput>) => setRoutes((current) => current.map((route) => (route.code === code ? { ...route, ...next } : route)));

  return (
    <>
      <Note>{copy.routing.source[found.source]}</Note>
      <table className="form-table routing">
        <thead><tr><th>{copy.routing.columns.language}</th><th>{copy.routing.columns.team}</th><th>{copy.routing.columns.lead}</th><th>{copy.routing.columns.reviewers}</th></tr></thead>
        <tbody>
          {production.languages.map((language) => {
            const route = routes.find((entry) => entry.code === language.code);
            if (!route) return null;
            const team = found.teams.find((entry) => entry.id === route.team?.id);
            const hint = suggest(language, found.teams);
            const members = team?.members ?? [];
            return (
              <tr key={language.code}>
                <td>{language.name}</td>
                <td data-label={copy.routing.columns.team}>
                  <Select<{ label: string; value: string }>
                    aria-label={`${language.name}: ${copy.routing.columns.team}`} isClearable isDisabled={found.teams.length === 0} placeholder=""
                    options={found.teams.map((entry) => ({ label: entry.name, value: entry.id }))}
                    value={route.team ? { label: route.team.name, value: route.team.id } : null}
                    onChange={(choice) => change(language.code, {
                      team: choice ? { id: choice.value, name: choice.label } : null, routingSource: choice ? found.source : "by_hand",
                    })}
                  />
                  {hint && route.team?.id === hint.team.id && <p className="hint">{found.source === "teamwork_graph" ? copy.routing.suggested(hint.match) : copy.routing.suggestedDirectory(hint.match)}</p>}
                  {team && members.length === 0 && <p className="hint">{copy.routing.noMembers}</p>}
                </td>
                <td data-label={copy.routing.columns.lead}><PersonPicker label={`${language.name}: ${copy.routing.columns.lead}`} value={route.lead} suggestions={members} onChange={(lead) => change(language.code, { lead })} /></td>
                <td data-label={copy.routing.columns.reviewers}><PeoplePicker label={`${language.name}: ${copy.routing.columns.reviewers}`} value={route.reviewers} suggestions={members} onChange={(reviewers) => change(language.code, { reviewers })} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="hint">{copy.routing.anyone}</p>
      {action.error && <Failure message={action.error} />}
      <div className="row">
        <Button appearance="primary" isLoading={action.busy} onClick={() => void action.run(async () => {
          await call("saveRouting", { productionId: production.id, routing: routes });
          await onSaved();
          setSaved(true);
        })}>{copy.routing.confirm}</Button>
        {saved && <span className="hint" role="status">{copy.common.saved}</span>}
      </div>
    </>
  );
}
