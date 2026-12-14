import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { replyTo, type TelegramMessage } from "@/lib/telegram-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ok = () => NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });

/**
 * Telegram webhook for @melbetagentsorgbot. Telegram sends the secret set with
 * `npm run telegram:webhook` in X-Telegram-Bot-Api-Secret-Token; anything else is
 * rejected. The reply is returned in the response body, which Telegram executes
 * as a sendMessage call, so no bot token is needed here.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET ?? "";
  const given = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!secret || given.length !== secret.length || !timingSafeEqual(Buffer.from(given), Buffer.from(secret)))
    return NextResponse.json({ ok: false }, { status: 401 });

  let message: TelegramMessage | undefined;
  try {
    const update = (await request.json()) as { message?: TelegramMessage };
    message = update.message;
  } catch {
    return ok(); // never make Telegram retry a malformed update
  }
  if (!message?.chat) return ok();

  const text = await replyTo(message).catch((error) => {
    console.error("[telegram-bot] reply failed:", error instanceof Error ? error.message : "unknown");
    return null;
  });
  if (!text) return ok();

  return NextResponse.json(
    {
      method: "sendMessage",
      chat_id: message.chat.id,
      text,
      reply_parameters: { message_id: message.message_id, allow_sending_without_reply: true },
      link_preview_options: { is_disabled: true },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export function GET() {
  return NextResponse.json({ ok: false }, { status: 405 });
}
