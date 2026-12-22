import { privacy } from "@forge/api";
import Resolver from "@forge/resolver";
import { randomBytes } from "node:crypto";
import type { Deps } from "./services/deps";
import { UserError } from "./services/deps";
import { callNames, run } from "./resolvers/index";
import { SqlStore } from "./store/sql";
import { ForgeJira } from "./jira/client";
import { ForgeConfluence } from "./confluence/client";
import { ForgeGraph } from "./graph/teams";
import { currentName } from "./jira/people";
import { refreshPeople } from "./services/privacy";

export { getLineContext, getPickupQueue, proposeVerdictAction } from "./actions/index";

const store = new SqlStore();

export function forgeDeps(accountId: string): Deps {
  return {
    store, accountId, jira: new ForgeJira(), confluence: new ForgeConfluence(), graph: new ForgeGraph(accountId),
    now: () => new Date().toISOString(), newId: () => randomBytes(5).toString("hex"),
  };
}

const resolver = new Resolver();
for (const name of callNames) {
  resolver.define(name, async ({ payload, context }) => {
    const accountId: unknown = context.accountId;
    if (typeof accountId !== "string" || accountId === "") return { ok: false, message: "Sign in to use Pickups.", expected: true };
    try {
      return await run(name, forgeDeps(accountId), payload ?? {});
    } catch (error) {
      if (error instanceof UserError) return { ok: false, message: error.message, expected: true };
      // Forge shows its own consent screen for these, so they must reach the platform.
      if (error instanceof Error && error.name === "NeedsAuthenticationError") throw error;
      console.error(name, error);
      return { ok: false, message: "", expected: false };
    }
  });
}

export const handler = resolver.getDefinitions();

/** Weekly: tells Atlassian whose names are stored, and erases or refreshes them when asked. */
export const reportPeople = (): Promise<void> =>
  refreshPeople({ store, currentName, report: (accounts) => privacy.reportPersonalData(accounts) });
