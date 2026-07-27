import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TelegrafModule } from 'nestjs-telegraf';
import { session } from 'telegraf';
import { AdminModule } from '../admin/admin.module';
import { ChannelsModule } from '../channels/channels.module';
import { UsersModule } from '../users/users.module';
import { WithdrawalsModule } from '../withdrawals/withdrawals.module';
import { BotService } from './bot.service';
import { MembershipService } from './membership.service';
import { RegisterChannelScene } from './scenes/register-channel.scene';
import { WithdrawScene } from './scenes/withdraw.scene';

@Module({
  imports: [
    TelegrafModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        token: config.getOrThrow<string>('botToken'),
        middlewares: [session()],
        // We drive the bot via webhook from main.ts; don't auto-launch
        // long-polling here.
        launchOptions: false,
      }),
    }),
    UsersModule,
    ChannelsModule,
    WithdrawalsModule,
    AdminModule,
  ],
  providers: [MembershipService, BotService, RegisterChannelScene, WithdrawScene],
})
export class TelegramModule {}
