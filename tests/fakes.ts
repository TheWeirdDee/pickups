import type { Actor } from "../src/core/types";
import type { ConfluenceClient, Deps, IssueInput, JiraClient } from "../src/services/deps";
import { MemoryStore } from "../src/store/memory";

/** Stand-ins for Jira and Confluence used by tests and the local harness. */
export class FakeJira implements JiraClient {
  readonly issues = new Map<string, IssueInput & { done: boolean }>();
  /** Creates this many more issues, then refuses. */
  allowance = Infinity;
  private next = 1;
  constructor(private readonly who: Actor = { id: "u1", name: "Dee" }) {}

  async create(issue: IssueInput): Promise<string> {
    const key = `PICK-${this.next}`;
    this.next += 1;
    this.issues.set(key, { ...issue, done: false });
    return key;
  }
  async createMany(issues: IssueInput[]) {
    const keys: (string | null)[] = [];
    for (const issue of issues) {
      if (this.allowance > 0) {
        this.allowance -= 1;
        keys.push(await this.create(issue));
      } else keys.push(null);
    }
    return { keys, error: keys.includes(null) ? "Jira refused some sub-tasks." : null };
  }
  async childrenOf(parentKey: string) {
    return [...this.issues].filter(([, issue]) => issue.parentKey === parentKey).map(([key, issue]) => ({ key, summary: issue.summary }));
  }
  readonly links: [parentKey: string, key: string][] = [];
  /** Refuses this many links, then works again. */
  linkFailures = 0;
  async linkTo(parentKey: string, key: string): Promise<void> {
    if (this.linkFailures > 0) {
      this.linkFailures -= 1;
      throw new Error("link refused");
    }
    this.links.push([parentKey, key]);
  }
  async states(keys: string[]) {
    return { done: keys.filter((key) => this.issues.get(key)?.done), missing: keys.filter((key) => !this.issues.has(key)) };
  }
  async close(key: string): Promise<boolean> {
    const issue = this.issues.get(key);
    if (issue) issue.done = true;
    return true;
  }
  async remove(key: string): Promise<void> { this.issues.delete(key); }
  async findProjects() {
    return [{ projectId: "1", projectKey: "PICK", projectName: "Pickups demo", subtaskTypeId: "11", parentTypeId: "10" }];
  }
  async findPeople(query: string) {
    return [this.who, { id: "u2", name: "Amira Haddad" }, { id: "u3", name: "Luc Martin" }]
      .filter((person) => person.name.toLowerCase().includes(query.toLowerCase()));
  }
  async me() { return this.who; }
}

export class FakeConfluence implements ConfluenceClient {
  readonly pages = new Map<string, { title: string; body: string; parentId: string | null }>();
  private next = 100;
  async createPage(input: { parentId: string | null; title: string; body: string }) {
    const id = String(this.next);
    this.next += 1;
    this.pages.set(id, input);
    return { id, url: `https://example.atlassian.net/wiki/pages/${id}` };
  }
  async updatePage(id: string, title: string, body: string) {
    const page = this.pages.get(id);
    if (!page) return null;
    this.pages.set(id, { ...page, title, body });
    return { id, url: `https://example.atlassian.net/wiki/pages/${id}` };
  }
  async remove(id: string): Promise<void> { this.pages.delete(id); }
  async findSpaces() {
    return [{ spaceId: "7", spaceKey: "LOC", spaceName: "Localization", parentPageId: "70", parentPageTitle: null }];
  }
  async findPages() { return [{ id: "70", title: "Localization home" }]; }
}

export function fakeDeps() {
  let tick = 0;
  const jira = new FakeJira();
  const confluence = new FakeConfluence();
  const store = new MemoryStore();
  const deps: Deps = {
    store, jira, confluence, accountId: "u1",
    graph: { teams: async () => ({
      source: "teamwork_graph" as const,
      teams: [{ id: "t1", name: "French studio", members: [{ id: "u3", name: "Luc Martin" }] }, { id: "t2", name: "Studio Berlin", members: [] }],
    }) },
    now: () => new Date(Date.UTC(2026, 11, 22, 9, 0, (tick += 1))).toISOString(),
    newId: () => `id${(tick += 1).toString(36)}`,
  };
  return { deps, jira, confluence, store };
}
