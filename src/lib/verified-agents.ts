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

export type AgentChange = "added" | "updated" | "revoked" | "restored" | "missing";

/** Adds an agent (or re-activates one), keeping any existing name or country unless new ones are given. */
export async function addAgent(username: string, displayName: string | null): Promise<AgentChange> {
  const { rows } = await getPool().query<{ inserted: boolean }>(
    `INSERT INTO verified_agents (telegram, display_name) VALUES ($1, $2)
     ON CONFLICT (telegram) DO UPDATE SET
       status = 'active',
       display_name = COALESCE(EXCLUDED.display_name, verified_agents.display_name),
       updated_at = now()
     RETURNING (xmax = 0) AS inserted`,
    [username, displayName],
  );
  return rows[0]?.inserted ? "added" : "updated";
}

/**
 * Marks an agent as revoked ("No longer our agent"). Agents that only exist in
 * siteConfig.verifiedAgents get a revoked database row, which overrides the list.
 */
export async function revokeAgent(username: string): Promise<AgentChange> {
  const pool = getPool();
  const updated = await pool.query(
    "UPDATE verified_agents SET status = 'revoked', updated_at = now() WHERE telegram = $1",
    [username],
  );
  if (updated.rowCount) return "revoked";
  if (!fromConfig(username)) return "missing";
  await pool.query("INSERT INTO verified_agents (telegram, status) VALUES ($1, 'revoked') ON CONFLICT DO NOTHING", [
    username,
  ]);
  return "revoked";
}

/** Every agent shown as official: active database rows plus the built-in list, minus database revocations. */
export async function listActiveAgents(): Promise<string[]> {
  const { rows } = await getPool().query<{ telegram: string; status: string }>(
    "SELECT telegram, status FROM verified_agents",
  );
  const revoked = new Set(rows.filter((r) => r.status !== "active").map((r) => r.telegram));
  const all = new Set(rows.filter((r) => r.status === "active").map((r) => r.telegram));
  for (const a of siteConfig.verifiedAgents) {
    const u = normalizeUsername(a.telegram);
    if (u && !revoked.has(u)) all.add(u);
  }
  return [...all].sort();
}
