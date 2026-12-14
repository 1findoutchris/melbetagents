import "server-only";
import { getPool } from "@/lib/db";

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

export async function lookupAgent(username: string): Promise<AgentLookup> {
  const { rows } = await getPool().query<{ display_name: string | null; country: string | null; status: string }>(
    "SELECT display_name, country, status FROM verified_agents WHERE telegram = $1",
    [username],
  );
  const row = rows[0];
  if (!row) return { status: "notFound", username };
  if (row.status !== "active") return { status: "revoked", username };
  return { status: "verified", username, displayName: row.display_name, country: row.country };
}
