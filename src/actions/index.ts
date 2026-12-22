import { accountFrom } from "../core/account";
import { lineContext, pickupQueue, proposeVerdict } from "../services/agent";
import { forgeDeps } from "../index";
import type { Deps } from "../services/deps";

type Inputs = Record<string, unknown>;

function action(work: (deps: Deps, inputs: Inputs) => Promise<Inputs>) {
  return async (payload: Inputs, context: unknown): Promise<Inputs> => {
    const accountId = accountFrom(payload, context);
    if (!accountId) return { error: "Pickups could not tell who is asking." };
    try {
      return await work(forgeDeps(accountId), payload);
    } catch (error) {
      console.error("action", error);
      return { error: error instanceof Error ? error.message : "The action failed." };
    }
  };
}

export const getPickupQueue = action(pickupQueue);
export const getLineContext = action(lineContext);
export const proposeVerdictAction = action(proposeVerdict);
