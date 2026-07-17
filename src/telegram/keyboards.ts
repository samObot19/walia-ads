import { Markup } from 'telegraf';

export const BTN_REGISTER = '📢 Register Channel';
export const BTN_WALLET = '💰 Wallet';
export const BTN_WITHDRAW = '💸 Withdraw';

export const mainKeyboard = () =>
  Markup.keyboard([[BTN_REGISTER], [BTN_WALLET, BTN_WITHDRAW]])
    .resize()
    .persistent();

export const withdrawalDecisionKeyboard = (withdrawalId: number) =>
  Markup.inlineKeyboard([
    Markup.button.callback('✅ Approve', `wd:approve:${withdrawalId}`),
    Markup.button.callback('❌ Reject', `wd:reject:${withdrawalId}`),
  ]);
