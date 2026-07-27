export interface AppConfig {
  botToken: string;
  databaseUrl: string;
  adminIds: number[];
  minMembers: number;
  rewardPerReferral: number;
  rewardPerChannel: number;
  minWithdrawal: number;
  leaderboardSize: number;
  webhookUrl: string;
  webhookPath: string;
  webhookSecretToken: string | null;
  port: number;
  requiredChannel: string;
  requiredChannelUrl: string;
}

function required(name: string): string {
  const v = process.env[name];
  if (!v || v.trim() === '') {
    throw new Error(`Missing required env var: ${name}`);
  }
  return v;
}

function parseNumber(name: string, fallback?: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    if (fallback !== undefined) return fallback;
    throw new Error(`Missing required numeric env var: ${name}`);
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    throw new Error(`Env var ${name} must be numeric, got "${raw}"`);
  }
  return n;
}

function parseAdminIds(raw: string): number[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((s) => {
      const n = Number(s);
      if (!Number.isInteger(n)) {
        throw new Error(`ADMIN_IDS entry "${s}" is not an integer`);
      }
      return n;
    });
}

function normalizePath(raw: string | undefined, fallback: string): string {
  const p = (raw ?? fallback).trim();
  if (!p) return fallback;
  return p.startsWith('/') ? p : '/' + p;
}

export default (): AppConfig => ({
  botToken: required('BOT_TOKEN'),
  databaseUrl: required('DATABASE_URL'),
  adminIds: parseAdminIds(process.env.ADMIN_IDS ?? ''),
  minMembers: parseNumber('MIN_MEMBERS', 1000),
  rewardPerReferral: parseNumber('REWARD_PER_REFERRAL', 1),
  rewardPerChannel: parseNumber('REWARD_PER_CHANNEL', 5),
  minWithdrawal: parseNumber('MIN_WITHDRAWAL', 10),
  leaderboardSize: parseNumber('LEADERBOARD_SIZE', 10),
  webhookUrl: required('WEBHOOK_URL').replace(/\/+$/, ''),
  webhookPath: normalizePath(process.env.WEBHOOK_PATH, '/telegram/webhook'),
  webhookSecretToken:
    (process.env.WEBHOOK_SECRET_TOKEN ?? '').trim() || null,
  port: parseNumber('PORT', 3000),
  requiredChannel: required('REQUIRED_CHANNEL').trim(),
  requiredChannelUrl: required('REQUIRED_CHANNEL_URL').trim(),
});
