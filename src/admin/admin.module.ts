import { Module } from '@nestjs/common';
import { ChannelsModule } from '../channels/channels.module';
import { UsersModule } from '../users/users.module';
import { WithdrawalsModule } from '../withdrawals/withdrawals.module';
import { AdminService } from './admin.service';

@Module({
  imports: [UsersModule, ChannelsModule, WithdrawalsModule],
  providers: [AdminService],
  exports: [AdminService],
})
export class AdminModule {}
