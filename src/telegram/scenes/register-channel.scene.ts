import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Ctx, InjectBot, Message, Wizard, WizardStep } from 'nestjs-telegraf';
import { Scenes, Telegraf } from 'telegraf';
import { ChannelsService } from '../../channels/channels.service';
import { UsersService } from '../../users/users.service';
import { channelDecisionKeyboard, mainKeyboard } from '../keyboards';
import { normalizeChannelIdentifier, safeSend } from '../telegram-utils';

export const REGISTER_CHANNEL_SCENE = 'register-channel';

type Ctx = Scenes.WizardContext;

// Rights the bot must be granted in the channel before we accept a
// registration. Keys match the ChatMemberAdministrator fields returned
// by getChatMember; labels are shown to users.
const REQUIRED_BOT_RIGHTS: ReadonlyArray<{
  key:
    | 'can_post_messages'
    | 'can_delete_messages'
    | 'can_promote_members';
  label: string;
}> = [
  { key: 'can_post_messages', label: 'Post Messages' },
  { key: 'can_delete_messages', label: 'Delete Messages' },
  { key: 'can_promote_members', label: 'Add New Admins' },
];

// Additional rights we surface to admins in the approval notification
// but do not require. Purely informational.
const REPORTED_EXTRA_RIGHTS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'can_edit_messages', label: 'Edit Messages' },
  { key: 'can_invite_users', label: 'Invite Users' },
  { key: 'can_change_info', label: 'Change Info' },
  { key: 'can_pin_messages', label: 'Pin Messages' },
  { key: 'can_manage_video_chats', label: 'Manage Video Chats' },
  { key: 'can_restrict_members', label: 'Restrict Members' },
];

type BotRightsResult = {
  granted: Record<string, boolean>;
  missingLabels: string[];
};

@Wizard(REGISTER_CHANNEL_SCENE)
export class RegisterChannelScene {
  private readonly log = new Logger(RegisterChannelScene.name);

  constructor(
    private readonly users: UsersService,
    private readonly channels: ChannelsService,
    private readonly config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
  ) {}

  private mainKeyboardFor(ctx: Ctx) {
    const id = ctx.from?.id;
    const adminIds = this.config.get<number[]>('adminIds') ?? [];
    return mainKeyboard(id != null && adminIds.includes(id));
  }

  @WizardStep(1)
  async askForChannel(@Ctx() ctx: Ctx): Promise<void> {
    await ctx.reply(
      'Send me your channel @username.\n\n' +
        '⚠️ Make sure I am added as an Admin of that channel first.\n\n' +
        'Send /cancel at any time to exit registration.',
    );
    ctx.wizard.next();
  }

  @WizardStep(2)
  async receiveChannel(
    @Ctx() ctx: Ctx,
    @Message('text') text: string | undefined,
  ): Promise<void> {
    if (!text) {
      await ctx.reply(
        '❌ Please send the channel @username as text, or /cancel to exit.',
      );
      return;
    }

    const trimmed = text.trim();
    if (/^\/cancel(\s|@|$)/i.test(trimmed)) {
      await ctx.reply('❎ Registration cancelled.', mainKeyboard());
      await ctx.scene.leave();
      return;
    }
    if (trimmed.startsWith('/')) {
      await ctx.reply(
        '❎ Registration cancelled (you sent a command). ' +
          'Use /register to start again.',
        this.mainKeyboardFor(ctx),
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
        this.mainKeyboardFor(ctx),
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

    // Read the fine-grained admin rights Telegram granted the bot.
    // Enforce that the required ones are on; anything less and the
    // owner has to re-grant.
    const rights = this.readBotRights(member);
    if (rights.missingLabels.length > 0) {
      await ctx.reply(
        `❌ Write error: in ${identifier} I am admin but I am missing these ` +
          `required permissions:\n` +
          rights.missingLabels.map((l) => `  • ${l}`).join('\n') +
          `\n\nOpen the channel → Administrators → tap my name → enable ` +
          `the missing toggles → tap Save. Then send the @username again.`,
      );
      return;
    }

    // Ownership check: only the channel's creator can register it. Any
    // other status (administrator, member, left, kicked, or "user not
    // found") is rejected. Requires the bot to be admin of the channel,
    // which we verified just above.
    let submitterStatus:
      | 'creator'
      | 'administrator'
      | 'member'
      | 'restricted'
      | 'left'
      | 'kicked'
      | null;
    try {
      const submitterMember = await ctx.telegram.getChatMember(chat.id, owner);
      submitterStatus = submitterMember.status;
    } catch (err) {
      this.log.warn(
        `getChatMember(${identifier}, submitter ${owner}) failed: ${
          (err as Error).message
        }`,
      );
      submitterStatus = null;
    }
    if (submitterStatus !== 'creator') {
      await ctx.reply(
        `❌ Write error: only the owner (creator) of ${identifier} can register it. ` +
          `Your status there is ${submitterStatus ?? 'not a member'}.\n\n` +
          `If you are the creator, make sure your Telegram account is the one ` +
          `that created the channel — being an admin is not enough.`,
        this.mainKeyboardFor(ctx),
      );
      await ctx.scene.leave();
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

    const created = await this.channels.create({
      ownerTelegramId: owner,
      channelIdentifier: identifier,
      channelTitle: title,
      memberCount,
    });

    await ctx.reply(
      `📨 Submitted for review.\n\n` +
        `Channel: ${identifier} (${memberCount} members)\n` +
        `Status: ⏳ pending admin approval\n\n` +
        `You will be notified once an admin approves or rejects it.`,
      this.mainKeyboardFor(ctx),
    );
    await ctx.scene.leave();

    await this.notifyAdmins(created.id, {
      identifier,
      title,
      memberCount,
      ownerTelegramId: owner,
      ownerUsername: ctx.from?.username ?? null,
      rights: rights.granted,
    });
  }

  // Extracts the fine-grained rights from getChatMember's response and
  // decides which required rights are missing. Creator has everything
  // implicitly; administrator has an explicit set of booleans.
  private readBotRights(
    member: Awaited<ReturnType<Telegraf['telegram']['getChatMember']>>,
  ): BotRightsResult {
    const granted: Record<string, boolean> = {};
    const missingLabels: string[] = [];

    if (member.status === 'creator') {
      for (const r of REQUIRED_BOT_RIGHTS) granted[r.key] = true;
      for (const r of REPORTED_EXTRA_RIGHTS) granted[r.key] = true;
      return { granted, missingLabels };
    }

    // Bot is administrator: check each field.
    const m = member as unknown as Record<string, unknown>;
    for (const r of REQUIRED_BOT_RIGHTS) {
      const ok = m[r.key] === true;
      granted[r.key] = ok;
      if (!ok) missingLabels.push(r.label);
    }
    for (const r of REPORTED_EXTRA_RIGHTS) {
      granted[r.key] = m[r.key] === true;
    }
    return { granted, missingLabels };
  }

  private formatRightsSummary(
    rights: Record<string, boolean>,
  ): string {
    const all = [...REQUIRED_BOT_RIGHTS, ...REPORTED_EXTRA_RIGHTS];
    const on: string[] = [];
    const off: string[] = [];
    for (const r of all) {
      (rights[r.key] ? on : off).push(r.label);
    }
    const onLine = on.length ? `✅ ${on.join(', ')}` : '✅ (none)';
    const offLine = off.length ? `\n⛔ ${off.join(', ')}` : '';
    return onLine + offLine;
  }

  private async notifyAdmins(
    channelId: number,
    info: {
      identifier: string;
      title: string;
      memberCount: number;
      ownerTelegramId: number | string;
      ownerUsername: string | null;
      rights: Record<string, boolean>;
    },
  ): Promise<void> {
    const adminIds = this.config.get<number[]>('adminIds') ?? [];
    if (adminIds.length === 0) return;
    const owner = info.ownerUsername
      ? `@${info.ownerUsername} (id ${info.ownerTelegramId})`
      : `id ${info.ownerTelegramId}`;
    const body =
      `🆕 Channel awaiting approval #${channelId}\n\n` +
      `Channel: ${info.identifier}\n` +
      `Title: ${info.title}\n` +
      `Members: ${info.memberCount}\n` +
      `Owner: ${owner}\n\n` +
      `Bot rights in channel:\n` +
      this.formatRightsSummary(info.rights);
    for (const adminId of adminIds) {
      await safeSend(this.bot, adminId, body, channelDecisionKeyboard(channelId));
    }
  }
}
