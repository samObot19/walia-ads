import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChannelsService } from '../channels/channels.service';
import { Channel } from '../database/entities/channel.entity';
import { User } from '../database/entities/user.entity';
import { UsersService, LeaderboardRow } from '../users/users.service';
import { WithdrawalsService } from '../withdrawals/withdrawals.service';

export interface AdminOverview {
  totalUsers: number;
  totalChannels: number;
  pendingChannels: number;
  pendingWithdrawals: number;
}

export interface UserListEntry {
  telegramId: string;
  username: string | null;
  channelCount: number;
  walletBalance: string;
  totalEarned: string;
}

export interface UserListPage {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  rows: UserListEntry[];
}

export interface UserDetail {
  user: User;
  invited: number;
  channels: Channel[];
}

@Injectable()
export class AdminService {
  private static readonly PAGE_SIZE = 10;

  constructor(
    private readonly users: UsersService,
    private readonly channels: ChannelsService,
    private readonly withdrawals: WithdrawalsService,
    private readonly config: ConfigService,
  ) {}

  isAdmin(telegramId: number | string): boolean {
    const ids = this.config.get<number[]>('adminIds') ?? [];
    const n = Number(telegramId);
    return ids.includes(n);
  }

  async overview(): Promise<AdminOverview> {
    const [totalUsers, totalChannels, pendingChannels, pendingWithdrawals] =
      await Promise.all([
        this.users.countAll(),
        this.channels.countAll(),
        this.channels.countByStatus('pending'),
        this.withdrawals.countByStatus('pending'),
      ]);
    return {
      totalUsers,
      totalChannels,
      pendingChannels,
      pendingWithdrawals,
    };
  }

  async userList(page: number): Promise<UserListPage> {
    const pageSize = AdminService.PAGE_SIZE;
    const p = Math.max(1, Math.floor(page));
    const { rows, total } = await this.users.listPaginated(p, pageSize);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const counts = await this.channels.countsByUser(
      rows.map((u) => u.telegramId),
    );
    const entries: UserListEntry[] = rows.map((u) => ({
      telegramId: u.telegramId,
      username: u.username,
      channelCount: counts.get(u.telegramId) ?? 0,
      walletBalance: u.walletBalance,
      totalEarned: u.totalEarned,
    }));
    return { page: p, pageSize, total, totalPages, rows: entries };
  }

  async userDetail(telegramId: number | string): Promise<UserDetail | null> {
    const user = await this.users.findByTelegramId(telegramId);
    if (!user) return null;
    const [invited, channels] = await Promise.all([
      this.users.countInvitedBy(user.telegramId),
      this.channels.findForUser(user.telegramId),
    ]);
    return { user, invited, channels };
  }

  async leaderboard(limit: number): Promise<LeaderboardRow[]> {
    return this.users.leaderboard(limit);
  }
}
