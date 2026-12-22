import { useState } from "react";
import Button from "@atlaskit/button/new";
import Heading from "@atlaskit/heading";
import Lozenge from "@atlaskit/lozenge";
import { copy } from "../content/copy";
import { call } from "../lib/bridge";
import { moneyList } from "../lib/format";
import { Go, useRouter } from "../lib/router";
import { useLoad } from "../lib/useLoad";
import { Busy, Empty, Failure, Skeleton, useAction } from "../components/ui";

export function Home() {
  const { data, error, reload } = useLoad(() => call("listProductions", {}), "home");
  const { go } = useRouter();
  const action = useAction();
  const [left, setLeft] = useState<number | null>(null);
  const practice = data?.productions.find((production) => production.practice);

  const load = () => action.run(async () => {
    const { productionId } = await call("loadPractice", {});
    go("p", productionId);
  });
  const unload = (productionId: string) => action.run(async () => {
    try {
      for (;;) {
        const step = await call("removeStep", { productionId });
        if (step.done) break;
        setLeft(step.remaining);
      }
    } finally {
      setLeft(null);
      await reload();
    }
  });
  const practiceButton = practice
    ? <Button isLoading={action.busy} onClick={() => void unload(practice.id)}>{copy.home.unload}</Button>
    : <Button isLoading={action.busy} appearance={data?.productions.length ? "default" : "primary"} onClick={() => void load()}>{copy.home.load}</Button>;

  return (
    <main>
      <header className="top">
        <div>
          <Heading as="h1" size="large">{copy.app}</Heading>
          <p className="tagline">{copy.tagline}</p>
        </div>
        {data && data.productions.length > 0 && (
          <div className="row wrap">
            {practiceButton}
            <Button appearance="primary" onClick={() => go("import")}>{copy.home.import}</Button>
          </div>
        )}
      </header>
      {left !== null && <Busy>{copy.home.removing(left)}</Busy>}
      {action.error && <Failure message={action.error} />}
      {error && <Failure message={copy.home.error} retry={() => void reload()} />}
      {!data && !error && <Skeleton />}
      {data && data.productions.length === 0 && (
        <Empty action={<div className="row wrap center">{practiceButton}<Button onClick={() => go("import")}>{copy.home.import}</Button></div>}>
          {copy.home.empty}
        </Empty>
      )}
      {data && data.productions.length > 0 && (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>{copy.home.columns.name}</th><th className="num">{copy.home.columns.languages}</th><th className="num">{copy.home.columns.lines}</th>
                <th>{copy.home.columns.master}</th><th className="num">{copy.home.columns.open}</th><th className="num">{copy.home.columns.cost}</th><th>{copy.home.columns.sync}</th>
              </tr>
            </thead>
            <tbody>
              {data.productions.map((production) => {
                const inStep = production.languagesInStep === production.languages;
                return (
                  <tr key={production.id}>
                    <td>
                      <Go to={["p", production.id]} className="link strong">{production.name}</Go>{" "}
                      {production.practice && <Lozenge appearance="new">{copy.common.practice}</Lozenge>}
                    </td>
                    <td className="num">{production.languages}</td>
                    <td className="num">{production.lines.toLocaleString()}</td>
                    <td><Lozenge appearance={production.locked ? "success" : "default"}>{production.locked ? copy.home.locked : copy.home.draft}</Lozenge></td>
                    <td className="num">{production.openPickups}</td>
                    <td className="num">{moneyList(production.cost)}</td>
                    <td>
                      {production.locked && (
                        <Lozenge appearance={inStep ? "success" : "moved"}>
                          {inStep ? copy.home.inStep : copy.home.sync(production.languagesInStep, production.languages)}
                        </Lozenge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
