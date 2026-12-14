import "server-only";
import { siteConfig, siteUrl } from "@/config/site";
import { isDatabaseConfigured } from "@/lib/db";
import { consumeLocal } from "@/lib/rate-limit";
import { addAgent, listActiveAgents, lookupAgent, normalizeUsername, revokeAgent } from "@/lib/verified-agents";

/**
 * Replies for @melbetagentsorgbot. Anyone can verify an agent in a private chat with
 * the bot; the staff group (TELEGRAM_GROUP_CHAT_ID) can also manage the agent list.
 * Replies are plain text, so nothing a user sends can change how they render.
 */

export type TelegramMessage = {
  message_id: number;
  chat: { id: number; type: "private" | "group" | "supergroup" | "channel" };
  from?: { id: number; is_bot?: boolean };
  text?: string;
  forward_origin?: { type: "user" | "hidden_user" | "chat" | "channel"; sender_user?: { username?: string } };
};

const HELP_PUBLIC = [
  "Check if someone is an official Melbet agent before you send them money.",
  "",
  "Send me their Telegram username, for example:",
  "@username",
  "",
  "You can also forward me a message they sent you.",
  "",
  `Or check on the website: ${siteUrl()}/verify`,
].join("\n");

const HELP_STAFF = [
  "Staff commands (this group only):",
  "/addagent @username [public name] — show as official agent",
  "/removeagent @username — show as no longer our agent",
  "/agents — list official agents",
  "/verify @username — check a username",
].join("\n");

function verdictText(result: Awaited<ReturnType<typeof lookupAgent>>): string {
  const handle = `@${result.username}`;
  if (result.status === "verified") {
    const details = [
      result.displayName && `Name: ${result.displayName}`,
      result.country && `Country: ${countryName(result.country)}`,
    ]
      .filter(Boolean)
      .join("\n");
    return [
      `✅ OFFICIAL AGENT`,
      "",
      `${handle} is an official ${siteConfig.displayName} agent.`,
      ...(details ? ["", details] : []),
      "",
      "Make sure you are chatting with exactly this username. Scammers copy names and photos, but they cannot copy a username.",
    ].join("\n");
  }
  return [
    result.status === "revoked" ? "❌ NO LONGER OUR AGENT" : "❌ NOT OUR AGENT",
    "",
    result.status === "revoked"
      ? `${handle} is no longer an official ${siteConfig.displayName} agent.`
      : `${handle} is not an official ${siteConfig.displayName} agent.`,
    "",
    "Do not send money, codes or personal details to this account.",
  ].join("\n");
}

function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function isStaffChat(chatId: number): boolean {
  const staff = (process.env.TELEGRAM_GROUP_CHAT_ID || process.env.TELEGRAM_CHAT_ID)?.trim();
  return Boolean(staff) && String(chatId) === staff;
}

/** Splits "/cmd@botname arg1 rest…" into the command and the rest. */
function parseCommand(text: string): { command: string; rest: string } | null {
  const match = /^\/([a-z_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(text.trim());
  return match ? { command: match[1].toLowerCase(), rest: (match[2] ?? "").trim() } : null;
}

/** Finds a username in free text: "@name", "t.me/name" or a lone word. */
function findUsername(text: string): string | null {
  const direct = normalizeUsername(text);
  if (direct) return direct;
  const token = /(?:t\.me\/|telegram\.me\/|@)([A-Za-z][A-Za-z0-9_]{4,31})\b/i.exec(text);
  return token ? normalizeUsername(token[1]) : null;
}

async function check(username: string): Promise<string> {
  try {
    return verdictText(await lookupAgent(username));
  } catch {
    return "Verification is not available right now. Please try again later, and do not send money until you can verify.";
  }
}

async function staffCommand(command: string, rest: string): Promise<string | null> {
  if (!["addagent", "removeagent", "agents"].includes(command)) return null;
  if (!isDatabaseConfigured()) return "The database is not configured, so the agent list cannot be changed.";
  try {
    if (command === "agents") {
      const agents = await listActiveAgents();
      return agents.length
        ? `Official agents (${agents.length}):\n${agents.map((a) => `• @${a}`).join("\n")}`
        : "No official agents yet. Add one with /addagent @username";
    }
    const [first = "", ...nameParts] = rest.split(/\s+/);
    const username = normalizeUsername(first);
    if (!username) return `Usage: /${command} @username${command === "addagent" ? " [public name]" : ""}`;
    if (command === "addagent") {
      const name = nameParts.join(" ").slice(0, 100).trim() || null;
      const change = await addAgent(username, name);
      return `✅ @${username} ${change === "added" ? "added as" : "is now"} an official agent${name ? ` (${name})` : ""}.`;
    }
    const change = await revokeAgent(username);
    return change === "missing"
      ? `@${username} is not on the list, so it already shows as not our agent.`
      : `❌ @${username} now shows as no longer our agent.`;
  } catch (error) {
    if ((error as { code?: string }).code === "42P01")
      return "The agent table does not exist yet. Run npm run db:migrate on the production database.";
    console.error("[telegram-bot] staff command failed:", error instanceof Error ? error.message : "unknown");
    return "That did not work. Please try again.";
  }
}

/** Returns the reply text for a message, or null to stay silent. */
export async function replyTo(message: TelegramMessage): Promise<string | null> {
  if (message.from?.is_bot) return null;
  const staff = isStaffChat(message.chat.id);
  const isPrivate = message.chat.type === "private";
  if (!staff && !isPrivate) return null; // ignore other groups and channels

  const text = message.text?.trim() ?? "";
  const cmd = parseCommand(text);

  if (staff) {
    // In the staff group, only react to commands so normal conversation is not interrupted.
    if (!cmd) return null;
    if (cmd.command === "help" || cmd.command === "start") return `${HELP_STAFF}\n\n${HELP_PUBLIC}`;
    if (cmd.command === "verify") {
      const username = findUsername(cmd.rest);
      return username ? check(username) : "Usage: /verify @username";
    }
    return staffCommand(cmd.command, cmd.rest);
  }

  // Private chat: anyone. Limit lookups per Telegram user so the list cannot be scraped.
  if (message.from && !consumeLocal(`tg:${message.from.id}`, 20, 60_000))
    return "Too many checks in a short time. Please wait a minute and try again.";

  if (message.forward_origin) {
    const origin = message.forward_origin;
    const forwarded = origin.type === "user" ? normalizeUsername(origin.sender_user?.username ?? "") : null;
    if (forwarded) return check(forwarded);
    return [
      "I cannot see who sent that message: the sender has no username or hides it when forwarded.",
      "",
      "Open their profile, copy their username (it starts with @) and send it to me.",
      "If they have no username, they are not one of our agents.",
    ].join("\n");
  }

  if (cmd && (cmd.command === "start" || cmd.command === "help")) return HELP_PUBLIC;
  const username = findUsername(cmd?.command === "verify" ? cmd.rest : text);
  if (username) return check(username);
  return `Please send a Telegram username, for example @username.\n\n${HELP_PUBLIC}`;
}
