import type { TeamsResult } from "../shared/api";
import type { GraphClient } from "../services/deps";

export class ForgeGraph implements GraphClient {
  async teams(): Promise<TeamsResult> {
    return { source: "by_hand", teams: [] };
  }
}
