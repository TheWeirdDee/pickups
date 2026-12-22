import api, { route } from "@forge/api";

/** Read as the app, because the weekly privacy job runs without a signed-in person. */
export async function currentName(accountId: string): Promise<string | null> {
  const response = await api.asApp().requestJira(route`/rest/api/3/user?accountId=${accountId}`, { headers: { Accept: "application/json" } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Jira could not read an account (${response.status}).`);
  const body: unknown = await response.json();
  const name = typeof body === "object" && body !== null && "displayName" in body ? body.displayName : null;
  return typeof name === "string" ? name : null;
}
