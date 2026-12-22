import type { ColumnRole } from "../../../../src/core/types";

/** Languages recognised from column headers, by code, English name and own name. */
export const LANGUAGES: readonly [code: string, name: string, ...aliases: string[]][] = [
  ["fr", "French", "français", "francais"], ["fr-ca", "French (Canada)", "canadian french"],
  ["de", "German", "deutsch"], ["es", "Spanish", "español", "espanol", "castellano"],
  ["es-mx", "Spanish (Mexico)", "mexican spanish"], ["es-419", "Spanish (Latin America)", "latam spanish", "latin american spanish"],
  ["it", "Italian", "italiano"], ["pt", "Portuguese", "português", "portugues"],
  ["pt-br", "Portuguese (Brazil)", "brazilian portuguese", "brazilian"], ["nl", "Dutch", "nederlands"],
  ["pl", "Polish", "polski"], ["cs", "Czech", "čeština"], ["sv", "Swedish", "svenska"], ["da", "Danish", "dansk"],
  ["nb", "Norwegian", "norsk"], ["fi", "Finnish", "suomi"], ["tr", "Turkish", "türkçe"], ["ru", "Russian", "русский"],
  ["uk", "Ukrainian", "українська"], ["el", "Greek", "ελληνικά"], ["ro", "Romanian", "română"], ["hu", "Hungarian", "magyar"],
  ["ar", "Arabic", "العربية"], ["he", "Hebrew", "עברית"], ["fa", "Persian", "farsi", "فارسی"], ["ur", "Urdu", "اردو"],
  ["hi", "Hindi", "हिन्दी"], ["bn", "Bengali", "বাংলা"], ["th", "Thai", "ไทย"], ["vi", "Vietnamese", "tiếng việt"],
  ["id", "Indonesian", "bahasa indonesia"], ["ms", "Malay", "bahasa melayu"], ["ja", "Japanese", "日本語"],
  ["ko", "Korean", "한국어"], ["zh-cn", "Chinese (Simplified)", "simplified chinese", "简体中文", "chinese", "mandarin"],
  ["zh-tw", "Chinese (Traditional)", "traditional chinese", "繁體中文"], ["sw", "Swahili", "kiswahili"],
  ["yo", "Yoruba", "yorùbá"], ["ha", "Hausa"], ["ig", "Igbo"], ["am", "Amharic", "አማርኛ"], ["zu", "Zulu"], ["af", "Afrikaans"],
  ["en-gb", "English (UK)", "uk english", "british english"], ["en-us", "English (US)", "us english", "american english"],
];

export function languageName(code: string): string {
  return LANGUAGES.find(([known]) => known === code)?.[1] ?? code;
}

const RECORDED = /\b(recorded|rec|recording|done|status|vo done)\b\??/i;

function findLanguage(header: string): string | null {
  const text = header.toLowerCase().replace(/[_./-]+/g, " ").replace(/\s+/g, " ").trim();
  const names = LANGUAGES.flatMap(([code, name, ...aliases]) => [name.toLowerCase(), ...aliases].map((alias) => ({ code, alias })))
    .sort((a, b) => b.alias.length - a.alias.length);
  const named = names.find(({ alias }) => text.includes(alias.replace(/[_./-]+/g, " ")));
  if (named) return named.code;
  const token = header.toLowerCase().replace(/_/g, "-").match(/(?:^|[\s([])([a-z]{2}(?:-[a-z0-9]{2,3})?)(?=$|[\s)\]:])/)?.[1];
  return LANGUAGES.find(([code]) => code === token)?.[0] ?? null;
}

/** First guess at what each column holds. Each single role is used once. The producer can change any of them. */
export function guessRoles(headers: readonly string[]): ColumnRole[] {
  const used = new Set<string>();
  const once = (role: ColumnRole): ColumnRole => {
    const key = "code" in role ? `${role.kind}:${role.code}` : role.kind;
    if (used.has(key)) return { kind: "keep" };
    used.add(key);
    return role;
  };
  return headers.map((header) => {
    const text = header.trim().toLowerCase();
    if (text === "") return { kind: "keep" };
    if (/^(line\s*)?(id|no\.?|number|#|key)$|line[\s_-]*(id|no|number)|string[\s_-]*id/.test(text)) return once({ kind: "line_id" });
    if (/speaker|character|voice|role|talent/.test(text)) return once({ kind: "speaker" });
    if (/duration|limit|max|seconds|length|timing/.test(text)) return once({ kind: "limit" });
    if (/note|comment|direction|context/.test(text)) return once({ kind: "notes" });
    if (/master|source|^english\b|original|^en$/.test(text) && !RECORDED.test(text)) return once({ kind: "master" });
    const code = findLanguage(header);
    if (code) return once(RECORDED.test(text) ? { kind: "language_recorded", code } : { kind: "language_text", code });
    if (/^(text|script|line|dialogue|copy)$/.test(text)) return once({ kind: "master" });
    return { kind: "keep" };
  });
}

/** A recorded flag as people write it: Yes, x, TRUE, 1, Recorded, Done, or a tick. */
export function isTicked(value: string): boolean {
  return /^(y|yes|x|true|1|recorded|done|ok|complete|completed|✓|✔|✅|oui|ja|sí|si)$/i.test(value.trim());
}
