import { createContext, useContext } from "react";
import type { LinesPage, ProductionView, StoredLine } from "../../../../src/shared/api";
import { call } from "./bridge";

export interface ProductionContextValue extends ProductionView {
  reload(): Promise<void>;
}

export const ProductionContext = createContext<ProductionContextValue | null>(null);

export function useProduction(): ProductionContextValue {
  const value = useContext(ProductionContext);
  if (!value) throw new Error("useProduction needs a production");
  return value;
}

const PAGE = 250;

/** Every line of a script, fetched in pages. */
export async function loadLines(productionId: string): Promise<LinesPage> {
  const first = await call("getLines", { productionId, offset: 0, limit: PAGE });
  const offsets: number[] = [];
  for (let offset = PAGE; offset < first.total; offset += PAGE) offsets.push(offset);
  const rest = await Promise.all(offsets.map((offset) => call("getLines", { productionId, offset, limit: PAGE })));
  return { ...first, lines: [first, ...rest].flatMap((page) => page.lines) };
}

export function lineMap(lines: readonly StoredLine[]): Map<string, StoredLine> {
  return new Map(lines.map((line) => [line.id, line]));
}
