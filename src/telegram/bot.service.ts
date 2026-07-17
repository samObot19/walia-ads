import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Action,
  Command,
  Ctx,
  Hears,
  InjectBot,
  Message,
  Start,
  Update,
} from 'nestjs-telegraf';
import { Context, Scenes, Telegraf } from 'telegraf';
import { AdminService } from '../admin/admin.service';
import { UsersService } from '../users/users.service';
import { WithdrawalsService } from '../withdrawals/withdrawals.service';
import {
  BTN_REGISTER,
  BTN_WALLET,
  BTN_WITHDRAW,
  mainKeyboard,
} from './keyboards';
import { REGISTER_CHANNEL_SCENE } from './scenes/register-channel.scene';
import { WITHDRAW_SCENE } from './scenes/withdraw.scene';
import { safeSend } from './telegram-utils';

type SceneCtx = Scenes.WizardContext & Context;

const MEDALS = ['🥇', '🥈', '🥉'];

@Update()
export class BotService {
  private readonly log = new Logger(BotService.name);

  constructor(
    private readonly users: UsersService,
    private readonly withdrawals: WithdrawalsService,
    private readonly admin: AdminService,
    private readonly config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
  ) {}

  private async getBotUsername(): Promise<string> {
    const me = await this.bot.telegram.getMe();
    return me.username;
  }

  private async sendReferralCreditIfAny(
    referrerTelegramId: string,
  ): Promise<void> {
    const reward = Number(this.config.get<number>('rewardPerReferral') ?? 0);
    if (reward <= 0) return;
    await this.users.creditEarning(referrerTelegramId, reward);
    await safeSend(
      this.bot,
      referrerTelegramId,
      `🎉 You got a referral! +${reward.toFixed(2)} added to your balance.`,
    );
  }

  @Start()
  async onStart(@Ctx() ctx: SceneCtx): Promise<void> {
    const from = ctx.from;
    if (!from) return;

    const { user, created } = await this.users.getOrCreate(
      from.id,
      from.username ?? null,
    );

    if (created) {
      const payload =
        'startPayload' in ctx && typeof (ctx as any).startPayload === 'string'
          ? ((ctx as any).startPayload as string).trim()
          : '';
      if (payload) {
        const referrer = await this.users.findByPromoCode(payload);
        if (referrer && referrer.telegramId !== user.telegramId) {
          await this.users.setReferredBy(user.telegramId, referrer.telegramId);
          await this.sendReferralCreditIfAny(referrer.telegramId);
        }
      }
    }

    await ctx.reply(
      `👋 Welcome!\n\n` +
        `Register your Telegram channel to start earning, and invite friends ` +
        `with your personal referral link.\n\n` +
        `Use the menu below to get started.`,
      mainKeyboard(),
    );
  }

  @Hears(BTN_REGISTER)
  @Command('register')
  async onRegister(@Ctx() ctx: SceneCtx): Promise<void> {
    if (!ctx.from) return;
    await this.users.getOrCreate(ctx.from.id, ctx.from.username ?? null);
    await ctx.scene.enter(REGISTER_CHANNEL_SCENE);
  }

  @Hears(BTN_WALLET)
  @Command('wallet')
  async onWallet(@Ctx() ctx: SceneCtx): Promise<void> {
    if (!ctx.from) return;
    const { user } = await this.users.getOrCreate(
      ctx.from.id,
      ctx.from.username ?? null,
    );
    const invited = await this.users.countInvitedBy(user.telegramId);
    const botUsername = await this.getBotUsername();
    const link = `https://t.me/${botUsername}?start=${user.promoCode}`;
    await ctx.reply(
      `💰 Wallet\n\n` +
        `Balance: ${Number(user.walletBalance).toFixed(2)}\n` +
        `Total earned: ${Number(user.totalEarned).toFixed(2)}\n` +
        `Users invited: ${invited}\n\n` +
        `🔗 Your referral link:\n${link}`,
      mainKeyboard(),
    );
  }

  @Hears(BTN_WITHDRAW)
  @Command('withdraw')
  async onWithdraw(@Ctx() ctx: SceneCtx): Promise<void> {
    if (!ctx.from) return;
    await this.users.getOrCreate(ctx.from.id, ctx.from.username ?? null);
    await ctx.scene.enter(WITHDRAW_SCENE);
  }

  @Command('leaderboard')
  async onLeaderboard(@Ctx() ctx: SceneCtx): Promise<void> {
    const size = Number(this.config.get<number>('leaderboardSize') ?? 10);
    const rows = await this.admin.leaderboard(size);
    if (rows.length === 0) {
      await ctx.reply('🏆 No earners yet — be the first!');
      return;
    }
    const lines = rows.map((r, i) => {
      const medal = MEDALS[i] ?? `${i + 1}.`;
      const name = r.username ? `@${r.username}` : `id ${r.telegramId}`;
      const total = Number(r.totalEarned).toFixed(2);
      return `${medal} ${name} — ${total} (${r.channelCount} channel${
        r.channelCount === 1 ? '' : 's'
      })`;
    });
    await ctx.reply(`🏆 Top earners\n\n${lines.join('\n')}`);
  }

  private assertAdmin(ctx: SceneCtx): boolean {
    const id = ctx.from?.id;
    if (!id) return false;
    return this.admin.isAdmin(id);
  }

  @Command('admin')
  async onAdmin(@Ctx() ctx: SceneCtx): Promise<void> {
    if (!this.assertAdmin(ctx)) return;
    const o = await this.admin.overview();
    await ctx.reply(
      `🛠 Admin dashboard\n\n` +
        `Users: ${o.totalUsers}\n` +
        `Channels: ${o.totalChannels}\n` +
        `Pending withdrawals: ${o.pendingWithdrawals}\n\n` +
        `Commands:\n` +
        `  /users [page] — paginated user list\n` +
        `  /user <telegram_id> — full detail for one user\n` +
        `  /proof <withdrawal_id> <text> — send payout proof (or reply to a photo)\n`,
    );
  }

  @Command('users')
  async onUsersList(
    @Ctx() ctx: SceneCtx,
    @Message('text') text: string | undefined,
  ): Promise<void> {
    if (!this.assertAdmin(ctx)) return;
    const parts = (text ?? '').trim().split(/\s+/);
    const page = Number(parts[1] ?? '1');
    const p = Number.isInteger(page) && page > 0 ? page : 1;
    const list = await this.admin.userList(p);
    if (list.rows.length === 0) {
      await ctx.reply(`No users on page ${list.page}.`);
      return;
    }
    const body = list.rows
      .map((u) => {
        const name = u.username ? `@${u.username}` : `id ${u.telegramId}`;
        return (
          `• ${name} (id ${u.telegramId})\n` +
          `    channels: ${u.channelCount}` +
          `  balance: ${Number(u.walletBalance).toFixed(2)}` +
          `  earned: ${Number(u.totalEarned).toFixed(2)}`
        );
      })
      .join('\n');
    await ctx.reply(
      `👥 Users (page ${list.page}/${list.totalPages}, ${list.total} total)\n\n` +
        body +
        (list.page < list.totalPages
          ? `\n\nNext: /users ${list.page + 1}`
          : ''),
    );
  }

  @Command('user')
  async onUserDetail(
    @Ctx() ctx: SceneCtx,
    @Message('text') text: string | undefined,
  ): Promise<void> {
    if (!this.assertAdmin(ctx)) return;
    const parts = (text ?? '').trim().split(/\s+/);
    const arg = parts[1];
    if (!arg) {
      await ctx.reply('Usage: /user <telegram_id>');
      return;
    }
    const detail = await this.admin.userDetail(arg);
    if (!detail) {
      await ctx.reply(`No user with telegram_id ${arg}.`);
      return;
    }
    const name = detail.user.username
      ? `@${detail.user.username}`
      : `id ${detail.user.telegramId}`;
    const channels = detail.channels.length
      ? detail.channels
          .map(
            (c) =>
              `  • ${c.channelIdentifier} — ${c.channelTitle} ` +
              `(${c.memberCount} members, ${c.status})`,
          )
          .join('\n')
      : '  (none)';
    await ctx.reply(
      `👤 ${name}\n\n` +
        `Balance: ${Number(detail.user.walletBalance).toFixed(2)}\n` +
        `Total earned: ${Number(detail.user.totalEarned).toFixed(2)}\n` +
        `Invited: ${detail.invited}\n` +
        `Promo code: ${detail.user.promoCode}\n\n` +
        `Channels:\n${channels}`,
    );
  }

  @Command('proof')
  async onProof(@Ctx() ctx: SceneCtx): Promise<void> {
    if (!this.assertAdmin(ctx)) return;
    const msg = ctx.message as any;
    const rawText: string = msg?.text ?? '';
    const afterCommand = rawText.replace(/^\/proof(@\S+)?\s*/i, '');
    const [idPart, ...rest] = afterCommand.trim().split(/\s+/);
    const wid = Number(idPart);
    if (!Number.isInteger(wid) || wid <= 0) {
      await ctx.reply('Usage: /proof <withdrawal_id> <text>, or reply to a photo.');
      return;
    }
    const w = await this.withdrawals.findById(wid);
    if (!w) {
      await ctx.reply(`No withdrawal #${wid}.`);
      return;
    }
    if (w.status !== 'approved') {
      await ctx.reply(
        `Withdrawal #${wid} is ${w.status}; proof can only be sent for approved withdrawals.`,
      );
      return;
    }

    const reply = msg?.reply_to_message;
    const captionText = rest.join(' ').trim();

    if (reply && Array.isArray(reply.photo) && reply.photo.length > 0) {
      const largest = reply.photo[reply.photo.length - 1];
      try {
        await ctx.telegram.sendPhoto(w.userTelegramId, largest.file_id, {
          caption:
            (captionText || `Payout proof for withdrawal #${w.id}`) +
            `\nAmount: ${Number(w.amount).toFixed(2)}`,
        });
        await this.withdrawals.setProof(
          w.id,
          `photo:${largest.file_id}${captionText ? ` — ${captionText}` : ''}`,
        );
        await ctx.reply(`✅ Proof photo sent to user for withdrawal #${wid}.`);
      } catch (err) {
        this.log.warn(`sendPhoto failed: ${(err as Error).message}`);
        await ctx.reply(`❌ Could not send photo (user may have blocked the bot).`);
      }
      return;
    }

    if (!captionText) {
      await ctx.reply(
        'Usage: /proof <withdrawal_id> <text>, or reply to a photo message with /proof <withdrawal_id>.',
      );
      return;
    }

    const sent = await safeSend(
      this.bot,
      w.userTelegramId,
      `📨 Payout proof for withdrawal #${w.id} ` +
        `(${Number(w.amount).toFixed(2)}):\n\n${captionText}`,
    );
    if (sent) {
      await this.withdrawals.setProof(w.id, `text: ${captionText}`);
      await ctx.reply(`✅ Proof sent to user for withdrawal #${wid}.`);
    } else {
      await ctx.reply('❌ Could not reach the user (they may have blocked the bot).');
    }
  }

  @Action(/^wd:approve:(\d+)$/)
  async onApprove(@Ctx() ctx: SceneCtx): Promise<void> {
    if (!this.assertAdmin(ctx)) {
      try {
        await ctx.answerCbQuery();
      } catch {}
      return;
    }
    const match = (ctx as any).match as RegExpExecArray | undefined;
    const id = Number(match?.[1]);
    if (!Number.isInteger(id)) {
      try {
        await ctx.answerCbQuery('Bad ID');
      } catch {}
      return;
    }
    const w = await this.withdrawals.approve(id);
    if (!w) {
      try {
        await ctx.answerCbQuery('Already handled or not found');
      } catch {}
      return;
    }
    try {
      await ctx.answerCbQuery('Approved');
    } catch {}
    try {
      await ctx.editMessageReplyMarkup(undefined);
    } catch {}
    await ctx.reply(`✅ Withdrawal #${w.id} approved.`);
    await safeSend(
      this.bot,
      w.userTelegramId,
      `✅ Your withdrawal #${w.id} for ${Number(w.amount).toFixed(2)} ` +
        `was approved. Payment proof will follow shortly.`,
    );
  }

  @Action(/^wd:reject:(\d+)$/)
  async onReject(@Ctx() ctx: SceneCtx): Promise<void> {
    if (!this.assertAdmin(ctx)) {
      try {
        await ctx.answerCbQuery();
      } catch {}
      return;
    }
    const match = (ctx as any).match as RegExpExecArray | undefined;
    const id = Number(match?.[1]);
    if (!Number.isInteger(id)) {
      try {
        await ctx.answerCbQuery('Bad ID');
      } catch {}
      return;
    }
    const w = await this.withdrawals.reject(id);
    if (!w) {
      try {
        await ctx.answerCbQuery('Already handled or not found');
      } catch {}
      return;
    }
    try {
      await ctx.answerCbQuery('Rejected');
    } catch {}
    try {
      await ctx.editMessageReplyMarkup(undefined);
    } catch {}
    await ctx.reply(`❌ Withdrawal #${w.id} rejected — funds refunded to user.`);
    await safeSend(
      this.bot,
      w.userTelegramId,
      `❌ Your withdrawal #${w.id} for ${Number(w.amount).toFixed(2)} ` +
        `was rejected. The amount has been refunded to your balance.`,
    );
  }
}
