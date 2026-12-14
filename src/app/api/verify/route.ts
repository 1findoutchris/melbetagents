import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { isDatabaseConfigured } from "@/lib/db";
import { consumeLocal } from "@/lib/rate-limit";
import { lookupAgent, normalizeUsername, type AgentLookup } from "@/lib/verified-agents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export type VerifyResponse =
  ({ ok: true } & AgentLookup) | { ok: false; error: "invalid" | "rateLimited" | "unavailable" | "rejected" };

/** Lookups allowed per IP per minute; enough for people, too few to enumerate usernames. */
const MAX_PER_MINUTE = 20;

function reply(body: VerifyResponse, status: number) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function ipKey(request: NextRequest): string {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  return createHash("sha256")
    .update(`verify:${process.env.IP_HASH_SALT ?? "melbetagents-dev-salt"}:${ip}`)
    .digest("hex");
}

export async function POST(request: NextRequest) {
  let username: string | null = null;
  try {
    const body: unknown = await request.json();
    const raw = body && typeof body === "object" ? (body as Record<string, unknown>).username : null;
    if (typeof raw === "string" && raw.length <= 200) username = normalizeUsername(raw);
  } catch {
    return reply({ ok: false, error: "rejected" }, 400);
  }
  if (!username) return reply({ ok: false, error: "invalid" }, 422);

  if (!consumeLocal(ipKey(request), MAX_PER_MINUTE, 60_000)) return reply({ ok: false, error: "rateLimited" }, 429);

  if (!isDatabaseConfigured()) {
    console.error("[verify] DATABASE_URL is not configured.");
    return reply({ ok: false, error: "unavailable" }, 503);
  }

  try {
    return reply({ ok: true, ...(await lookupAgent(username)) }, 200);
  } catch (error) {
    console.error("[verify] lookup failed:", error instanceof Error ? error.message : error);
    return reply({ ok: false, error: "unavailable" }, 503);
  }
}

export function GET() {
  return reply({ ok: false, error: "rejected" }, 405);
}
