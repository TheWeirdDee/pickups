import { describe, expect, it, vi } from "vitest";
import { ForgeGraph, type AskGraph } from "../src/graph/teams";

vi.mock("@forge/api", () => ({ default: {} }));

const last = { hasNextPage: false, endCursor: null };

describe("teams from the Teamwork Graph", () => {
  it("reads every page of teams with their members and keeps the plain team ID", async () => {
    const ask: AskGraph = async (query, { id, after }) => {
      if (query.includes("atlassianTeamMembers")) return { data: { found: { edges: [{ node: { accountId: "u3", name: "Luc Martin" } }], pageInfo: last } } };
      expect(id).toBe("ari:cloud:identity::user/u1");
      return after === null
        ? { data: { found: { edges: [{ node: { id: "ari:cloud:identity::team/t1", displayName: "French studio" } }], pageInfo: { hasNextPage: true, endCursor: "2" } } } }
        : { data: { found: { edges: [{ node: { id: "ari:cloud:identity::team/t2", displayName: "Studio Berlin" } }], pageInfo: last } } };
    };
    const members = [{ id: "u3", name: "Luc Martin" }];
    expect(await new ForgeGraph("u1", ask).teams()).toEqual({
      source: "teamwork_graph", teams: [{ id: "t1", name: "French studio", members }, { id: "t2", name: "Studio Berlin", members }],
    });
  });

  it("leaves routing to the producer when the graph refuses", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await new ForgeGraph("u1", async () => ({ errors: [{ message: "Not allowed" }] })).teams()).toEqual({ source: "by_hand", teams: [] });
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});
