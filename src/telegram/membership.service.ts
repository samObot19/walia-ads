import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Context, Telegraf } from 'telegraf';
import { JOIN_CHECK_CALLBACK, joinGateKeyboard } from './keyboards';

const CACHE_TTL_MS = 30_000;

@Injectable()
export class MembershipService implements OnModuleInit {
  private readonly log = new Logger(MembershipService.name);
  private readonly cache = new Map<number, { ok: boolean; at: number }>();

  constructor(
    private readonly config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
  ) {}

  onModuleInit(): void {
    const adminIds = new Set(this.config.get<number[]>('adminIds') ?? []);
    this.bot.use(async (ctx, next) => {
      const from = ctx.from;
      if (!from) return next();
      if (adminIds.has(from.id)) return next();

      // /start runs to completion so the referral payload still credits;
      // the handler itself gates at the end.
      const text =
        ctx.message && 'text' in ctx.message
          ? (ctx.message.text as string | undefined)
          : undefined;
      if (text && /^\/start(\s|@|$)/.test(text)) return next();

      // Let the "I have joined" recheck through.
      const cbData =
        ctx.callbackQuery && 'data' in ctx.callbackQuery
          ? (ctx.callbackQuery.data as string | undefined)
          : undefined;
      if (cbData === JOIN_CHECK_CALLBACK) return next();

      if (await this.isMember(from.id)) return next();

      // Non-member: short-circuit with the join gate.
      if (cbData) {
        try {
          await ctx.answerCbQuery('Please join the channel first.');
        } catch {}
      }
      await this.sendJoinGate(ctx);
    });
  }

  get channel(): string {
    return this.config.getOrThrow<string>('requiredChannel');
  }

  get channelUrl(): string {
    return this.config.getOrThrow<string>('requiredChannelUrl');
  }

  invalidate(userId: number): void {
    this.cache.delete(userId);
  }

  async isMember(userId: number): Promise<boolean> {
    const now = Date.now();
    const cached = this.cache.get(userId);
    if (cached && now - cached.at < CACHE_TTL_MS) return cached.ok;

    let ok = false;
    try {
      const m = await this.bot.telegram.getChatMember(this.channel, userId);
      ok =
        m.status === 'creator' ||
        m.status === 'administrator' ||
        m.status === 'member' ||
        (m.status === 'restricted' &&
          (m as { is_member?: boolean }).is_member === true);
    } catch (err) {
      this.log.warn(
        `getChatMember(${this.channel}, ${userId}) failed: ${
          (err as Error).message
        }`,
      );
      ok = false;
    }
    this.cache.set(userId, { ok, at: now });
    return ok;
  }

  async sendJoinGate(ctx: Context): Promise<void> {
    await ctx.reply(
      `👋 Before you can use this bot, please join our channel:\n` +
        `${this.channelUrl}\n\n` +
        `After joining, tap "✅ I have joined" to continue.`,
      joinGateKeyboard(this.channelUrl),
    );
  }
}
