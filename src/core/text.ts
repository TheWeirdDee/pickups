/** Collapses runs of whitespace so spacing-only edits compare equal. */
export function collapseSpacing(text: string): string {
  return text.replace(/[\s\u00a0\u200b]+/gu, " ").trim();
}

/** Form used for matching rows: spacing, case, quotes and dashes are levelled. */
export function normalize(text: string): string {
  return collapseSpacing(text)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/\u2026/g, "...");
}

const segmenter = new Intl.Segmenter("en", { granularity: "word" });

export interface Token {
  text: string;
  word: boolean;
}

export function tokenize(text: string): Token[] {
  return [...segmenter.segment(text)].map((part) => ({ text: part.segment, word: part.isWordLike ?? false }));
}

export interface DiffPart {
  text: string;
  changed: boolean;
}

export interface WordDiff {
  before: DiffPart[];
  after: DiffPart[];
}

function commonFlags(left: string[], right: string[]): { left: boolean[]; right: boolean[] } {
  const columns = right.length + 1;
  const table = new Uint32Array((left.length + 1) * columns);
  const at = (row: number, column: number): number => table[row * columns + column] ?? 0;
  for (let row = left.length - 1; row >= 0; row -= 1) {
    for (let column = right.length - 1; column >= 0; column -= 1) {
      table[row * columns + column] =
        left[row] === right[column]
          ? at(row + 1, column + 1) + 1
          : Math.max(at(row + 1, column), at(row, column + 1));
    }
  }
  const leftKept = left.map(() => false);
  const rightKept = right.map(() => false);
  let row = 0;
  let column = 0;
  while (row < left.length && column < right.length) {
    if (left[row] === right[column]) {
      leftKept[row] = true;
      rightKept[column] = true;
      row += 1;
      column += 1;
    } else if (at(row + 1, column) >= at(row, column + 1)) row += 1;
    else column += 1;
  }
  return { left: leftKept, right: rightKept };
}

function merge(tokens: Token[], kept: boolean[]): DiffPart[] {
  const parts: DiffPart[] = [];
  tokens.forEach((token, index) => {
    const changed = !kept[index];
    const last = parts[parts.length - 1];
    if (last && last.changed === changed) last.text += token.text;
    else parts.push({ text: token.text, changed });
  });
  return parts;
}

export function wordDiff(before: string, after: string): WordDiff {
  const left = tokenize(before);
  const right = tokenize(after);
  const kept = commonFlags(left.map((token) => token.text), right.map((token) => token.text));
  return { before: merge(left, kept.left), after: merge(right, kept.right) };
}

/** Words added, replaced or removed, counted once per replaced word. */
export function changedWords(before: string, after: string): number {
  const words = (text: string): string[] => tokenize(text).filter((token) => token.word).map((token) => token.text);
  const left = words(before);
  const right = words(after);
  const kept = commonFlags(left, right);
  const lost = kept.left.filter((flag) => !flag).length;
  const gained = kept.right.filter((flag) => !flag).length;
  return Math.max(lost, gained);
}

/** Characters as a reader sees them, spaces included. */
export function characterCount(text: string): number {
  return [...collapseSpacing(text).normalize("NFC")].length;
}
