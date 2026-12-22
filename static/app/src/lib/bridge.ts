import type { ApiName, Payload, Result } from "../../../../src/shared/api";
import type { Wire } from "../../../../src/resolvers/index";
import { copy } from "../content/copy";

/** A message written for the person using the page. */
export class CallError extends Error {}

export interface Host {
  invoke<N extends ApiName>(name: N, payload: Payload<N>): Promise<Wire<Result<N>>>;
  attach(pageId: string, fileName: string, data: Uint8Array<ArrayBuffer>): Promise<boolean>;
  rovoAvailable(): Promise<boolean>;
  askAgent(prompt: string): Promise<void>;
  openLink(url: string): Promise<void>;
  pageLink(path: string): Promise<string>;
  history(): Promise<HistoryLike>;
  enableTheme(): Promise<void>;
}

export interface HistoryLike {
  location: { pathname: string };
  push(path: string): void;
  listen(listener: () => void): () => void;
}

export const host: Host = import.meta.env.MODE === "harness"
  ? (await import("../dev/harness")).harnessHost
  : (await import("./forge")).forgeHost;

export async function call<N extends ApiName>(name: N, payload: Payload<N>): Promise<Result<N>> {
  let reply: Wire<Result<N>>;
  try {
    reply = await host.invoke(name, payload);
  } catch (error) {
    console.error(name, error);
    throw new CallError(copy.common.failed);
  }
  if (reply.ok) return reply.value;
  throw new CallError(reply.expected ? reply.message : copy.common.failed);
}

export function messageOf(error: unknown): string {
  return error instanceof CallError ? error.message : copy.common.failed;
}
