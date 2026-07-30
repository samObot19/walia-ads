import { Logger } from '@nestjs/common';
import { Telegraf } from 'telegraf';

const log = new Logger('TelegramUtils');

// Formats a numeric amount as USD, e.g. 1.5 → "$1.50", "3" → "$3.00".
// Falls back to "$0.00" for anything non-numeric so display never breaks.
export function formatMoney(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  return `$${(Number.isFinite(n) ? n : 0).toFixed(2)}`;
}

export function normalizeChannelIdentifier(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const noAt = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
  if (!/^[A-Za-z][A-Za-z0-9_]{4,}$/.test(noAt)) return null;
  return '@' + noAt;
}

/**
 * Best-effort direct message; swallows errors (blocked bot, unknown chat, etc).
 * Returns true if the send appeared to succeed.
 */
export async function safeSend(
  bot: Telegraf,
  chatId: number | string,
  text: string,
  extra?: Parameters<Telegraf['telegram']['sendMessage']>[2],
): Promise<boolean> {
  try {
    await bot.telegram.sendMessage(chatId, text, extra);
    return true;
  } catch (err) {
    log.warn(`sendMessage to ${chatId} failed: ${(err as Error).message}`);
    return false;
  }
}
