import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot, Ctx, Message, Wizard, WizardStep } from 'nestjs-telegraf';
import { Scenes, Telegraf } from 'telegraf';
import { UsersService } from '../../users/users.service';
import { WithdrawalsService } from '../../withdrawals/withdrawals.service';
import { mainKeyboard, withdrawalDecisionKeyboard } from '../keyboards';
import { formatMoney, safeSend } from '../telegram-utils';

export const WITHDRAW_SCENE = 'withdraw';

type Ctx = Scenes.WizardContext;

@Wizard(WITHDRAW_SCENE)
export class WithdrawScene {
  private readonly log = new Logger(WithdrawScene.name);

  constructor(
    private readonly users: UsersService,
    private readonly withdrawals: WithdrawalsService,
    private readonly config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
  ) {}

  private mainKeyboardFor(ctx: Ctx) {
    const id = ctx.from?.id;
    const adminIds = this.config.get<number[]>('adminIds') ?? [];
    return mainKeyboard(id != null && adminIds.includes(id));
  }

  @WizardStep(1)
  async askForAmount(@Ctx() ctx: Ctx): Promise<void> {
    const from = ctx.from?.id;
    if (!from) {
      await ctx.reply('❌ Cannot identify you. Try /start again.');
      await ctx.scene.leave();
      return;
    }
    const user = await this.users.findByTelegramId(from);
    const balance = user?.walletBalance ?? 0;
    const min = this.config.get<number>('minWithdrawal') ?? 0;
    await ctx.reply(
      `Your current balance: ${formatMoney(balance)}\n` +
        `Minimum withdrawal: ${formatMoney(min)}\n\n` +
        'How much would you like to withdraw? (Send a number, or /cancel)',
    );
    ctx.wizard.next();
  }

  @WizardStep(2)
  async receiveAmount(
    @Ctx() ctx: Ctx,
    @Message('text') text: string | undefined,
  ): Promise<void> {
    if (!text) {
      await ctx.reply('❌ Please send the amount as a number.');
      return;
    }
    const trimmed = text.trim();
    if (trimmed.startsWith('/')) {
      await ctx.reply('❎ Withdrawal cancelled.', mainKeyboard());
      await ctx.scene.leave();
      return;
    }

    const amount = Number(trimmed.replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0) {
      await ctx.reply('❌ That is not a valid amount. Try again, or /cancel.');
      return;
    }

    const min = Number(this.config.get<number>('minWithdrawal') ?? 0);
    if (amount < min) {
      await ctx.reply(
        `❌ Minimum withdrawal is ${formatMoney(min)}. Try again, or /cancel.`,
      );
      return;
    }

    const from = ctx.from?.id;
    if (!from) {
      await ctx.reply('❌ Cannot identify you. Try /start again.');
      await ctx.scene.leave();
      return;
    }

    const user = await this.users.findByTelegramId(from);
    if (!user) {
      await ctx.reply('❌ Account not found. Try /start.');
      await ctx.scene.leave();
      return;
    }
    if (Number(user.walletBalance) < amount) {
      await ctx.reply(
        `❌ Insufficient balance. You have ${formatMoney(user.walletBalance)}.`,
        this.mainKeyboardFor(ctx),
      );
      await ctx.scene.leave();
      return;
    }

    const rounded = Math.round(amount * 100) / 100;
    const w = await this.withdrawals.create(from, rounded);
    if (!w) {
      await ctx.reply(
        '❌ Could not hold funds — you may have overlapping requests. ' +
          'Please try again in a moment.',
        this.mainKeyboardFor(ctx),
      );
      await ctx.scene.leave();
      return;
    }

    await ctx.reply(
      `✅ Withdrawal #${w.id} for ${formatMoney(w.amount)} is pending — ` +
        'wait for approval.',
      this.mainKeyboardFor(ctx),
    );

    const admins = this.config.get<number[]>('adminIds') ?? [];
    const uname = ctx.from?.username ? `@${ctx.from.username}` : '(no username)';
    const notification =
      `💸 New withdrawal request\n\n` +
      `ID: ${w.id}\n` +
      `User: ${uname} (${from})\n` +
      `Amount: ${formatMoney(w.amount)}\n\n` +
      `Use /proof ${w.id} <text or reply-to-photo> to send payout proof.`;
    for (const adminId of admins) {
      await safeSend(this.bot, adminId, notification, {
        reply_markup: withdrawalDecisionKeyboard(w.id).reply_markup,
      });
    }

    await ctx.scene.leave();
  }
}
