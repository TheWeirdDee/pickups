import api from "@forge/api";
import type { TeamChoice, TeamsResult } from "../shared/api";
import type { GraphClient } from "../services/deps";

const PAGE = 25;
const MAX_PAGES = 8;

interface GraphNode {
  id?: string;
  accountId?: string;
  name?: string | null;
  displayName?: string | null;
}

interface Connection {
  edges?: ({ node?: GraphNode | null } | null)[] | null;
  pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
}

interface Reply {
  data?: { found?: Connection | null } | null;
  errors?: { message?: string }[];
}

export type AskGraph = (query: string, variables: Record<string, string | null>) => Promise<Reply>;

const TEAMS = `query pickups_teams($id: ID!, $after: String) {
  found: atlassianUserInTeams(userId: $id, first: ${PAGE}, after: $after) {
    edges { node { ... on AtlassianTeam { id displayName } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

const MEMBERS = `query pickups_teamMembers($id: ID!, $after: String) {
  found: atlassianTeamMembers(teamAri: $id, first: ${PAGE}, after: $after) {
    edges { node { ... on AtlassianUser { accountId name } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

async function askForge(query: string, variables: Record<string, string | null>): Promise<Reply> {
  const response = await api.asUser().requestTeamworkGraph(query, variables);
  const text = await response.text();
  if (!response.ok) throw new Error(`Teamwork Graph answered ${response.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text) as Reply;
}

async function everything(ask: AskGraph, query: string, id: string): Promise<GraphNode[]> {
  const nodes: GraphNode[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const reply: Reply = await ask(query, { id, after });
    if (reply.errors?.length) throw new Error(reply.errors.map((error) => error.message ?? "Unknown error").join(" "));
    const found = reply.data?.found;
    for (const edge of found?.edges ?? []) if (edge?.node) nodes.push(edge.node);
    after = found?.pageInfo?.hasNextPage ? found.pageInfo.endCursor ?? null : null;
    if (!after) break;
  }
  return nodes;
}

/** Jira's Team field takes the plain ID at the end of the graph's resource identifier. */
const plainId = (ari: string): string => ari.slice(ari.lastIndexOf("/") + 1);

export class ForgeGraph implements GraphClient {
  constructor(private readonly accountId: string, private readonly ask: AskGraph = askForge) {}

  /** The teams the producer belongs to, with their members. Without an answer, routing is done by hand. */
  async teams(): Promise<TeamsResult> {
    try {
      const found = await everything(this.ask, TEAMS, `ari:cloud:identity::user/${this.accountId}`);
      const teams = await Promise.all(found.flatMap((team) => (team.id && team.displayName ? [this.withMembers(team.id, team.displayName)] : [])));
      return teams.length > 0 ? { source: "teamwork_graph", teams } : { source: "by_hand", teams: [] };
    } catch (error) {
      console.error("Teamwork Graph teams", error);
      return { source: "by_hand", teams: [] };
    }
  }

  private async withMembers(ari: string, name: string): Promise<TeamChoice> {
    const members = await everything(this.ask, MEMBERS, ari);
    return {
      id: plainId(ari), name,
      members: members.flatMap((person) => (person.accountId ? [{ id: person.accountId, name: person.name ?? person.accountId }] : [])),
    };
  }
}
