import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Ctx, Message, Wizard, WizardStep } from 'nestjs-telegraf';
import { Scenes, Telegraf } from 'telegraf';
import { ChannelsService } from '../../channels/channels.service';
import { UsersService } from '../../users/users.service';
import { mainKeyboard } from '../keyboards';
import { normalizeChannelIdentifier } from '../telegram-utils';

export const REGISTER_CHANNEL_SCENE = 'register-channel';

type Ctx = Scenes.WizardContext;

@Wizard(REGISTER_CHANNEL_SCENE)
export class RegisterChannelScene {
  private readonly log = new Logger(RegisterChannelScene.name);

  constructor(
    private readonly users: UsersService,
    private readonly channels: ChannelsService,
    private readonly config: ConfigService,
  ) {}

  @WizardStep(1)
  async askForChannel(@Ctx() ctx: Ctx): Promise<void> {
    await ctx.reply(
      'Send me your channel @username.\n\n' +
        '⚠️ Make sure I am added as an Admin of that channel first.',
    );
    ctx.wizard.next();
  }

  @WizardStep(2)
  async receiveChannel(
    @Ctx() ctx: Ctx,
    @Message('text') text: string | undefined,
  ): Promise<void> {
    if (!text) {
      await ctx.reply('❌ Please send the channel @username as text.');
      return;
    }

    if (text.trim().startsWith('/')) {
      await ctx.reply(
        '❎ Registration cancelled.',
        mainKeyboard(),
      );
      await ctx.scene.leave();
      return;
    }

    const identifier = normalizeChannelIdentifier(text);
    if (!identifier) {
      await ctx.reply(
        '❌ Write error: that does not look like a channel @username. ' +
          'It should look like @mychannel.',
      );
      return;
    }

    const owner = ctx.from?.id;
    if (!owner) {
      await ctx.reply('❌ Cannot identify you. Try /start again.');
      await ctx.scene.leave();
      return;
    }

    if (await this.channels.existsForUser(owner, identifier)) {
      await ctx.reply(
        `❌ Write error: you have already registered ${identifier}.`,
        mainKeyboard(),
      );
      await ctx.scene.leave();
      return;
    }

    let chat: Awaited<ReturnType<Telegraf['telegram']['getChat']>>;
    try {
      chat = await ctx.telegram.getChat(identifier);
    } catch (err) {
      this.log.warn(`getChat(${identifier}) failed: ${(err as Error).message}`);
      await ctx.reply(
        '❌ Write error: I cannot find that channel. Check the @username and ' +
          'make sure the channel is public (or that I am added as admin).',
      );
      return;
    }

    if (chat.type !== 'channel') {
      await ctx.reply(
        `❌ Write error: ${identifier} is not a channel (it is a ${chat.type}).`,
      );
      return;
    }

    const botInfo = await ctx.telegram.getMe();
    let member: Awaited<ReturnType<Telegraf['telegram']['getChatMember']>>;
    try {
      member = await ctx.telegram.getChatMember(chat.id, botInfo.id);
    } catch (err) {
      this.log.warn(
        `getChatMember(${identifier}, bot) failed: ${(err as Error).message}`,
      );
      await ctx.reply(
        '❌ Write error: I could not check my admin status in that channel. ' +
          'Please add me as an Admin and try again.',
      );
      return;
    }

    if (member.status !== 'administrator' && member.status !== 'creator') {
      await ctx.reply(
        `❌ Write error: I am not an admin of ${identifier}. ` +
          'Please add me as an Admin and try again.',
      );
      return;
    }

    let memberCount: number;
    try {
      memberCount = await ctx.telegram.getChatMembersCount(chat.id);
    } catch (err) {
      this.log.warn(
        `getChatMembersCount(${identifier}) failed: ${(err as Error).message}`,
      );
      await ctx.reply(
        '❌ Write error: I could not read the member count of that channel.',
      );
      return;
    }

    const minMembers = this.config.get<number>('minMembers') ?? 1000;
    if (memberCount <= minMembers) {
      await ctx.reply(
        `❌ Write error: ${identifier} has ${memberCount} members. ` +
          `You need more than ${minMembers} to register.`,
      );
      await ctx.scene.leave();
      return;
    }

    const title =
      'title' in chat && typeof chat.title === 'string' ? chat.title : identifier;

    await this.channels.create({
      ownerTelegramId: owner,
      channelIdentifier: identifier,
      channelTitle: title,
      memberCount,
    });

    const reward = Number(this.config.get<number>('rewardPerChannel') ?? 0);
    if (reward > 0) {
      await this.users.creditEarning(owner, reward);
    }

    await ctx.reply(
      `✅ The channel added successfully.\n\n` +
        `Channel: ${identifier} (${memberCount} members)\n` +
        (reward > 0 ? `Reward credited: +${reward.toFixed(2)}` : ''),
      mainKeyboard(),
    );
    await ctx.scene.leave();
  }
}
