import { setGlobalTheme } from "@atlaskit/tokens/set-global-theme";
import { fakeDeps } from "../../../../tests/fakes";
import { run } from "../../../../src/resolvers/index";
import { UserError } from "../../../../src/services/deps";
import type { Host } from "../lib/bridge";

/** Runs the real services in the browser over in-memory stand-ins, for local work and browser tests. */
const world = fakeDeps();
const listeners = new Set<() => void>();
window.addEventListener("hashchange", () => listeners.forEach((listener) => listener()));
Object.assign(window, { harness: world });

export const harnessHost: Host = {
  async invoke(name, payload) {
    // Copied both ways, as the real bridge does.
    try {
      return structuredClone(await run(name, world.deps, structuredClone(payload)));
    } catch (error) {
      if (error instanceof UserError) return { ok: false, message: error.message, expected: true };
      console.error(error);
      return { ok: false, message: "", expected: false };
    }
  },
  attach: async () => true,
  rovoAvailable: async () => !location.search.includes("rovo=off"),
  askAgent: async () => { throw new Error("no chat here"); },
  openLink: async (url) => { console.info("open", url); },
  pageLink: async (path) => `${location.origin}/#${path}`,
  history: async () => ({
    get location() { return { pathname: decodeURI(location.hash.slice(1)) || "/" }; },
    push: (path) => { location.hash = path; },
    listen: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  }),
  enableTheme: async () => { await setGlobalTheme({ colorMode: location.search.includes("dark") ? "dark" : "light" }); },
};
