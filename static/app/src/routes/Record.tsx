import Heading from "@atlaskit/heading";
import { copy } from "../content/copy";
import { call } from "../lib/bridge";
import { names } from "../lib/format";
import { useProduction } from "../lib/production";
import { useLoad } from "../lib/useLoad";
import { Empty, Failure, Skeleton, VerdictLabel } from "../components/ui";

export function Record() {
  const { production } = useProduction();
  const loaded = useLoad(() => call("getAgentRecord", { productionId: production.id }), production.id);
  if (loaded.error && !loaded.data) return <Failure message={loaded.error} retry={() => void loaded.reload()} />;
  if (!loaded.data) return <Skeleton />;
  const { data } = loaded;
  if (data.made === 0) return <Empty>{copy.record.empty}</Empty>;
  const { counts, columns } = copy.record;
  return (
    <>
      <dl className="figures band">
        <div><dt>{counts.made}</dt><dd>{data.made}</dd></div><div><dt>{counts.approved}</dt><dd>{data.approved}</dd></div><div><dt>{counts.edited}</dt><dd>{data.edited}</dd></div>
        <div><dt>{counts.overruled}</dt><dd>{data.overruled}</dd></div><div><dt>{counts.refused}</dt><dd>{data.refusedForLength}</dd></div>
      </dl>
      <Heading as="h2" size="small">{copy.record.title}</Heading>
      {data.disagreements.length === 0 ? <p className="hint">{copy.record.agreed}</p> : (
        <div className="scroll">
          <table>
            <thead><tr><th>{columns.line}</th><th>{columns.language}</th><th>{columns.proposed}</th><th>{columns.outcome}</th><th>{columns.why}</th></tr></thead>
            <tbody>
              {data.disagreements.map(({ proposal, finalText, finalVerdict }) => (
                <tr key={proposal.id}>
                  <td>{proposal.lineId}</td><td>{names([proposal.code], production.languages)}</td>
                  <td><VerdictLabel verdict={proposal.verdict} /><p dir="auto">{proposal.draft ?? proposal.reason}</p></td>
                  <td>{proposal.outcome === "edited" ? counts.edited : counts.overruled}{finalVerdict && proposal.outcome === "overruled" && <p className="hint">{copy.changes.verdict[finalVerdict]}</p>}</td>
                  <td dir="auto">{proposal.reviewerReason ?? finalText}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
