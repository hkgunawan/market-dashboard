// One-time setup of the daily Telegram message, run on the PC:
//
//   1. In Telegram, open @BotFather, send /newbot, and give the bot a name.
//   2. Put the token it answers with into .env.local:  TELEGRAM_BOT_TOKEN=123456:ABC…
//   3. Send any message to your new bot, so it knows the chat.
//   4. npm run telegram:setup
//
// This finds the chat, sends a test message, and saves TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID as
// GitHub secrets with `gh`, plus ALERT_WATCHLIST and FINNHUB_API_KEY when .env.local has them.
// It prints no secret.
import { spawnSync } from "node:child_process";

const REPO = "hkgunawan/market-dashboard";
const token = process.env.TELEGRAM_BOT_TOKEN;

async function telegram<T>(method: string, body?: object): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const answer = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
  if (!answer.ok) throw new Error(`Telegram said: ${answer.description ?? res.status}`);
  return answer.result as T;
}

function saveSecret(name: string, value: string) {
  // the value goes in on stdin, so it never shows in a process list or a log
  const r = spawnSync("gh", ["secret", "set", name, "-R", REPO], { input: value, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`gh could not save ${name}: ${r.stderr.trim()}`);
}

async function main() {
  if (!token) {
    console.error("TELEGRAM_BOT_TOKEN is not in .env.local. Steps 1 and 2 at the top of scripts/telegram-setup.ts.");
    process.exit(1);
  }
  const bot = await telegram<{ username: string }>("getMe");
  console.log(`Bot: @${bot.username}`);

  const updates = await telegram<{ message?: { chat: { id: number; type: string } } }[]>("getUpdates");
  const chat = updates.map((u) => u.message?.chat).filter((c) => c?.type === "private").at(-1);
  if (!chat) {
    console.error(`No message found. Send any message to @${bot.username} in Telegram, then run this again.`);
    process.exit(1);
  }

  await telegram("sendMessage", {
    chat_id: chat.id,
    text: "Markets is connected. You'll get one message a day, after the nightly scan.",
  });
  console.log("Test message sent. Check Telegram.");

  const secrets: [string, string | undefined][] = [
    ["TELEGRAM_BOT_TOKEN", token],
    ["TELEGRAM_CHAT_ID", String(chat.id)],
    ["ALERT_WATCHLIST", process.env.ALERT_WATCHLIST],
    ["FINNHUB_API_KEY", process.env.FINNHUB_API_KEY],
  ];
  const saved: string[] = [];
  for (const [name, value] of secrets) {
    if (!value) continue;
    saveSecret(name, value);
    saved.push(name);
  }
  console.log(`Saved as GitHub secrets of ${REPO}: ${saved.join(", ")}`);
}

main().catch((err) => {
  console.error(String((err as Error).message).replaceAll(token || "\u0000", "***"));
  process.exit(1);
});
