// Manage the official agent list shown by the /verify page.
//
//   npm run agents -- list
//   npm run agents -- add @username [--name "Display name"] [--country KE] [--note "internal note"]
//   npm run agents -- remove @username     (marks as revoked: the site says "no longer our agent")
//   npm run agents -- restore @username    (marks as active again)
//   npm run agents -- delete @username     (removes completely: the site says "not our agent")
//
// Reads DATABASE_URL / DATABASE_SSL from the environment, .env.local or .env.
import pg from "pg";

for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile?.(file);
  } catch {
    // file is optional
  }
}

const usage = `Usage:
  npm run agents -- list
  npm run agents -- add @username [--name "Display name"] [--country KE] [--note "internal note"]
  npm run agents -- remove @username
  npm run agents -- restore @username
  npm run agents -- delete @username`;

const [command, target, ...rest] = process.argv.slice(2);
const flags = {};
for (let i = 0; i < rest.length; i += 2) {
  if (!rest[i]?.startsWith("--") || rest[i + 1] === undefined) {
    console.error(usage);
    process.exit(1);
  }
  flags[rest[i].slice(2)] = rest[i + 1];
}

function username(value) {
  const handle = String(value ?? "")
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?(t\.me|telegram\.me)\//i, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "");
  if (!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(handle)) {
    console.error(`"${value ?? ""}" is not a valid Telegram username.\n\n${usage}`);
    process.exit(1);
  }
  return handle.toLowerCase();
}

if (!["list", "add", "remove", "restore", "delete"].includes(command)) {
  console.error(usage);
  process.exit(1);
}
const country = flags.country?.toUpperCase();
if (country && !/^[A-Z]{2}$/.test(country)) {
  console.error("--country must be a two-letter code such as KE, ET or NG.");
  process.exit(1);
}
const user = command === "list" ? null : username(target);

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. See .env.example.");
  process.exit(1);
}
const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.DATABASE_SSL === "require"
      ? { rejectUnauthorized: true }
      : process.env.DATABASE_SSL === "no-verify"
        ? { rejectUnauthorized: false }
        : undefined,
});

try {
  await client.connect();
  if (command === "list") {
    const { rows } = await client.query(
      "SELECT telegram, status, display_name, country, note, created_at FROM verified_agents ORDER BY status, telegram",
    );
    if (rows.length === 0) console.log("No agents yet. Add one with: npm run agents -- add @username");
    for (const r of rows) {
      const extra = [r.display_name, r.country, r.note && `note: ${r.note}`].filter(Boolean).join(" · ");
      console.log(`${r.status === "active" ? "✓" : "✗"} @${r.telegram}  [${r.status}]${extra ? `  ${extra}` : ""}`);
    }
    console.log(`\n${rows.filter((r) => r.status === "active").length} active, ${rows.length} total.`);
  } else if (command === "add") {
    await client.query(
      `INSERT INTO verified_agents (telegram, display_name, country, note)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (telegram) DO UPDATE SET
         status = 'active',
         display_name = COALESCE(EXCLUDED.display_name, verified_agents.display_name),
         country = COALESCE(EXCLUDED.country, verified_agents.country),
         note = COALESCE(EXCLUDED.note, verified_agents.note),
         updated_at = now()`,
      [user, flags.name ?? null, country ?? null, flags.note ?? null],
    );
    console.log(`✓ @${user} is now shown as an official agent.`);
  } else {
    const result =
      command === "delete"
        ? await client.query("DELETE FROM verified_agents WHERE telegram = $1", [user])
        : await client.query("UPDATE verified_agents SET status = $2, updated_at = now() WHERE telegram = $1", [
            user,
            command === "remove" ? "revoked" : "active",
          ]);
    if (result.rowCount === 0) {
      console.error(`@${user} is not in the list.`);
      process.exitCode = 1;
    } else {
      console.log(
        {
          remove: `✗ @${user} is now shown as "no longer our agent".`,
          restore: `✓ @${user} is an official agent again.`,
          delete: `@${user} was deleted; the site now shows "not our agent".`,
        }[command],
      );
    }
  }
} catch (error) {
  console.error(
    error.code === "42P01"
      ? "The verified_agents table is missing. Run: npm run db:migrate"
      : `Failed: ${error.message}`,
  );
  process.exitCode = 1;
} finally {
  await client.end();
}
