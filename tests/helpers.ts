import type { LanguageConfig, MasterLine, Rate } from "../src/core/types";
import type { ImportRow } from "../src/core/matching";
import { newLine } from "../src/core/changes";

export function line(lineId: string, text: string, options: {
  position?: number; speaker?: string; limit?: string | null;
  languages?: Record<string, { text: string; recorded: boolean }>;
} = {}): MasterLine {
  return newLine({
    id: `m-${lineId}`, productionId: "p", lineId, position: options.position ?? Number(lineId.replace(/\D/g, "")) - 1,
    edit: { speaker: options.speaker ?? "Guide", text, limit: options.limit ?? null, notes: "" },
    kept: {}, languages: options.languages ?? {}, pinned: true,
  });
}

export function row(index: number, text: string, options: { lineId?: string; speaker?: string; limit?: string | null } = {}): ImportRow {
  return {
    row: index, lineId: options.lineId ?? null, speaker: options.speaker ?? "Guide", text,
    limit: options.limit ?? null, notes: "", kept: {}, languages: {},
  };
}

export function language(code: string, rate: Rate | null = null): LanguageConfig {
  return { code, name: code, team: null, lead: null, reviewers: [], routingSource: "by_hand", charactersPerSecond: null, rate };
}
