import type { ReactNode } from "react";
import Heading from "@atlaskit/heading";
import Lozenge from "@atlaskit/lozenge";
import { copy } from "../content/copy";
import { call } from "../lib/bridge";
import { ProductionContext } from "../lib/production";
import { Go } from "../lib/router";
import { useLoad } from "../lib/useLoad";
import { Failure, Skeleton } from "../components/ui";
import { ChangeSetPage, ChangeSets } from "./ChangeSets";
import { ImportMaster } from "./ImportMaster";
import { LanguagePage, Languages } from "./Language";
import { Matrix } from "./Matrix";
import { RateCard } from "./RateCard";
import { Record } from "./Record";
import { Routing } from "./Routing";
import { Settings } from "./Settings";
import { Sync } from "./Sync";

function screen(parts: string[]): ReactNode {
  const [name, first, second] = parts;
  switch (name) {
    case "import": return <ImportMaster />;
    case "changes": return <ChangeSets />;
    case "change": return first ? <ChangeSetPage key={first} changeSetId={first} code={second} /> : <ChangeSets />;
    case "sync": return <Sync />;
    case "language": return first ? <LanguagePage key={first} code={first} /> : <Languages />;
    case "rates": return <RateCard />;
    case "routing": return <Routing />;
    case "record": return <Record />;
    case "settings": return <Settings />;
    default: return <Matrix highlighted={name === "line" ? first : undefined} />;
  }
}

const TABS = [
  ["", copy.nav.script, ["", "import", "line"]], ["changes", copy.nav.changes, ["changes", "change"]], ["sync", copy.nav.sync, ["sync"]],
  ["language", copy.nav.languages, ["language"]], ["rates", copy.nav.rates, ["rates"]], ["routing", copy.nav.routing, ["routing"]],
  ["record", copy.nav.record, ["record"]], ["settings", copy.nav.settings, ["settings"]],
] as const;

export function ProductionPage({ productionId, parts }: { productionId: string; parts: string[] }) {
  const loaded = useLoad(() => call("getProduction", { productionId }), productionId);
  if (loaded.error && !loaded.data) {
    return <main><nav className="crumbs"><Go to={[]}>{copy.home.title}</Go></nav><Failure message={loaded.error} retry={() => void loaded.reload()} /></main>;
  }
  if (!loaded.data) return <main><Skeleton /></main>;
  const { production } = loaded.data;
  const here = parts[0] ?? "";
  return (
    <ProductionContext.Provider value={{ ...loaded.data, reload: loaded.reload }}>
      <main className={here === "" || here === "line" ? "wide" : ""}>
        <nav className="crumbs"><Go to={[]}>{copy.home.title}</Go></nav>
        <div className="row wrap title">
          <Heading as="h1" size="large">{production.name}</Heading>
          {production.practice && <Lozenge appearance="new">{copy.common.practice}</Lozenge>}
        </div>
        <nav className="tabs">
          {TABS.map(([key, label, active]) => (
            <Go key={key} to={key ? ["p", production.id, key] : ["p", production.id]} current={active.some((entry) => entry === here)} className="tab">{label}</Go>
          ))}
        </nav>
        {screen(parts)}
      </main>
    </ProductionContext.Provider>
  );
}
