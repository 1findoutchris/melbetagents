import "server-only";
import { siteConfig } from "@/config/site";
import { getPool, isDatabaseConfigured } from "@/lib/db";

export type AgentLookup =
  | { status: "verified"; username: string; displayName: string | null; country: string | null }
  | { status: "revoked"; username: string }
  | { status: "notFound"; username: string };

/**
 * Accepts "@name", "name", "t.me/name" or "https://t.me/name" and returns the
 * lowercased username, or null if it cannot be a Telegram username.
 */
export function normalizeUsername(value: string): string | null {
  const handle = value
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?(t\.me|telegram\.me)\//i, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "");
  return /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(handle) ? handle.toLowerCase() : null;
}

function fromConfig(username: string): AgentLookup | null {
  const agent = siteConfig.verifiedAgents.find((a) => normalizeUsername(a.telegram) === username);
  return agent ? { status: "verified", username, displayName: agent.name, country: agent.country } : null;
}

/** The database entry wins when there is one; otherwise the list in siteConfig is used. */
export async function lookupAgent(username: string): Promise<AgentLookup> {
  if (!isDatabaseConfigured()) return fromConfig(username) ?? { status: "notFound", username };
  let row: { display_name: string | null; country: string | null; status: string } | undefined;
  try {
    const { rows } = await getPool().query<{ display_name: string | null; country: string | null; status: string }>(
      "SELECT display_name, country, status FROM verified_agents WHERE telegram = $1",
      [username],
    );
    row = rows[0];
  } catch (error) {
    // Table not created yet (migration pending): fall back to the built-in list only.
    if ((error as { code?: string }).code !== "42P01") throw error;
  }
  if (!row) return fromConfig(username) ?? { status: "notFound", username };
  if (row.status !== "active") return { status: "revoked", username };
  return { status: "verified", username, displayName: row.display_name, country: row.country };
}
