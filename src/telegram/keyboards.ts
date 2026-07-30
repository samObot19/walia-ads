import { Markup } from 'telegraf';

export const BTN_REGISTER = '📢 Register Channel';
export const BTN_MY_CHANNELS = '📂 My Channels';
export const BTN_WALLET = '💰 Wallet';
export const BTN_WITHDRAW = '💸 Withdraw';
export const BTN_REFER = '🔗 Refer';
export const BTN_LEADERBOARD = '🏆 Leaderboard';
export const BTN_ADMIN = '🛠 Admin';

export const mainKeyboard = (isAdmin = false) =>
  Markup.keyboard(
    isAdmin
      ? [
          [BTN_REGISTER, BTN_MY_CHANNELS],
          [BTN_WALLET, BTN_WITHDRAW],
          [BTN_REFER, BTN_LEADERBOARD],
          [BTN_ADMIN],
        ]
      : [
          [BTN_REGISTER, BTN_MY_CHANNELS],
          [BTN_WALLET, BTN_WITHDRAW],
          [BTN_REFER, BTN_LEADERBOARD],
        ],
  )
    .resize()
    .persistent();

export const withdrawalDecisionKeyboard = (withdrawalId: number) =>
  Markup.inlineKeyboard([
    Markup.button.callback('✅ Approve', `wd:approve:${withdrawalId}`),
    Markup.button.callback('❌ Reject', `wd:reject:${withdrawalId}`),
  ]);

export const channelDecisionKeyboard = (channelId: number) =>
  Markup.inlineKeyboard([
    Markup.button.callback('✅ Approve', `ch:approve:${channelId}`),
    Markup.button.callback('❌ Reject', `ch:reject:${channelId}`),
  ]);

export const adminMenuKeyboard = () =>
  Markup.inlineKeyboard([
    [Markup.button.callback('👥 Users', 'adm:users:1')],
    [Markup.button.callback('📂 Pending channels', 'adm:pending:1')],
  ]);

export const JOIN_CHECK_CALLBACK = 'join:check';

export const joinGateKeyboard = (channelUrl: string) =>
  Markup.inlineKeyboard([
    [Markup.button.url('📣 Join channel', channelUrl)],
    [Markup.button.callback('✅ I have joined', JOIN_CHECK_CALLBACK)],
  ]);
