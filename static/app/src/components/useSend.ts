import { useState } from "react";
import type { ChangeSet, LanguageConfig, LanguageSend, Production } from "../../../../src/core/types";
import type { ReviewItem } from "../../../../src/shared/api";
import { call, host } from "../lib/bridge";
import { fileName } from "../lib/format";
import { lineMap, loadLines } from "../lib/production";
import { writePickups } from "../xlsx/write";

export interface SendState { created: number; total: number; error: string | null }

export function pickupRows(items: readonly ReviewItem[], code: string): ReviewItem[] {
  return items.filter((item) => item.code === code && item.verdict === "re_record" && item.wasRecorded && item.carriedInto === null);
}

export function sheetName(production: Production, language: LanguageConfig, number: number): string {
  return fileName(production.name, "pickups", language.name, `CS-${number}`);
}

export async function pickupSheet(production: Production, code: string, items: readonly ReviewItem[]): Promise<Uint8Array<ArrayBuffer>> {
  const { lines } = await loadLines(production.id);
  return writePickups(production.layout, code, items, lineMap(lines));
}

/** Drives a send step by step: parent, sub-tasks in batches, the page, then the spreadsheet on that page. */
export function useSend(production: Production) {
  const [progress, setProgress] = useState<SendState | null>(null);
  const send = async (changeSet: ChangeSet, language: LanguageConfig, items: readonly ReviewItem[]): Promise<LanguageSend | null> => {
    setProgress({ created: 0, total: pickupRows(items, language.code).length, error: null });
    try {
      let created = -1;
      for (;;) {
        const step = await call("sendStep", { changeSetId: changeSet.id, code: language.code });
        if (step.error || (!step.done && step.created === created)) {
          setProgress({ created: step.created, total: step.total, error: step.error ?? "" });
          return null;
        }
        setProgress({ created: step.created, total: step.total, error: null });
        created = step.created;
        if (!step.done) continue;
        let attached = false;
        if (step.send.pageId) {
          const data = await pickupSheet(production, language.code, pickupRows(items, language.code));
          attached = await host.attach(step.send.pageId, sheetName(production, language, changeSet.number), data).catch(() => false);
        }
        await call("finishSend", { changeSetId: changeSet.id, code: language.code, attached });
        setProgress(null);
        return step.send;
      }
    } catch (error) {
      setProgress(null);
      throw error;
    }
  };
  return { progress, send };
}
