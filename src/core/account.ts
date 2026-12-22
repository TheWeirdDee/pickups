function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function read(source: unknown, ...path: string[]): string | null {
  let value = source;
  for (const key of path) value = isRecord(value) ? value[key] : undefined;
  return typeof value === "string" && value !== "" ? value : null;
}

/** The person comes from the invocation context. An account ID among the inputs is ignored. */
export function accountFrom(payload: unknown, context: unknown): string | null {
  return read(context, "principal", "accountId") ?? read(context, "accountId") ?? read(payload, "context", "accountId");
}
