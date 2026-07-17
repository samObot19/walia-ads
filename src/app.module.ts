import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminModule } from './admin/admin.module';
import { ChannelsModule } from './channels/channels.module';
import configuration from './config/configuration';
import { Channel } from './database/entities/channel.entity';
import { User } from './database/entities/user.entity';
import { Withdrawal } from './database/entities/withdrawal.entity';
import { TelegramModule } from './telegram/telegram.module';
import { UsersModule } from './users/users.module';
import { WithdrawalsModule } from './withdrawals/withdrawals.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        url: config.getOrThrow<string>('databaseUrl'),
        entities: [User, Channel, Withdrawal],
        synchronize: false,
        migrationsRun: false,
        logging: false,
      }),
    }),
    UsersModule,
    ChannelsModule,
    WithdrawalsModule,
    AdminModule,
    TelegramModule,
  ],
})
export class AppModule {}
