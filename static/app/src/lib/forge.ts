import { invoke, requestConfluence, rovo, router, view } from "@forge/bridge";
import type { Wire } from "../../../../src/resolvers/index";
import type { Result } from "../../../../src/shared/api";
import type { Host } from "./bridge";

/** The page running inside Atlassian. */
export const forgeHost: Host = {
  async invoke(name, payload) {
    const reply = await invoke<Wire<Result<typeof name>>>(name, payload);
    return "body" in reply ? reply.body : reply;
  },
  async attach(pageId, fileName, data) {
    const form = new FormData();
    form.append("file", new File([data], fileName, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    form.append("minorEdit", "true");
    const response = await requestConfluence(`/wiki/rest/api/content/${encodeURIComponent(pageId)}/child/attachment`, {
      method: "PUT", headers: { "X-Atlassian-Token": "no-check" }, body: form,
    });
    if (!response.ok) console.error("attach", response.status, await response.text());
    return response.ok;
  },
  rovoAvailable: () => rovo.isEnabled().catch(() => false),
  askAgent: (prompt) => rovo.open({ type: "forge", agentKey: "pickups-agent", agentName: "Pickups", prompt }),
  openLink: async (url) => { await router.open(url); },
  async pageLink(path) {
    const base = document.referrer;
    const page = await router.getUrl({ target: "module", moduleKey: "pickups-page" }).catch(() => null);
    return `${(page?.toString() ?? base).replace(/\/$/, "")}${path}`;
  },
  history: () => view.createHistory(),
  enableTheme: () => view.theme.enable(),
};
