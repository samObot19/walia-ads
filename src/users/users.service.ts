import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import { DataSource, Repository } from 'typeorm';
import { User } from '../database/entities/user.entity';

export interface LeaderboardRow {
  telegramId: string;
  username: string | null;
  totalEarned: string;
  channelCount: number;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly repo: Repository<User>,
    private readonly dataSource: DataSource,
  ) {}

  private generatePromoCode(): string {
    return randomBytes(4).toString('hex');
  }

  async findByTelegramId(telegramId: number | string): Promise<User | null> {
    return this.repo.findOne({ where: { telegramId: String(telegramId) } });
  }

  async findByPromoCode(code: string): Promise<User | null> {
    return this.repo.findOne({ where: { promoCode: code } });
  }

  async getOrCreate(
    telegramId: number | string,
    username: string | null,
  ): Promise<{ user: User; created: boolean }> {
    const idStr = String(telegramId);
    const existing = await this.repo.findOne({ where: { telegramId: idStr } });
    if (existing) {
      if ((username ?? null) !== existing.username) {
        existing.username = username;
        await this.repo.save(existing);
      }
      return { user: existing, created: false };
    }

    for (let attempt = 0; attempt < 5; attempt++) {
      const promoCode = this.generatePromoCode();
      const exists = await this.repo.findOne({ where: { promoCode } });
      if (exists) continue;
      const user = this.repo.create({
        telegramId: idStr,
        username,
        walletBalance: '0',
        totalEarned: '0',
        promoCode,
        referredBy: null,
      });
      const saved = await this.repo.save(user);
      return { user: saved, created: true };
    }
    throw new Error('Failed to generate a unique promo code after 5 attempts');
  }

  async setReferredBy(
    telegramId: number | string,
    referrerTelegramId: number | string,
  ): Promise<void> {
    await this.repo.update(
      { telegramId: String(telegramId) },
      { referredBy: String(referrerTelegramId) },
    );
  }

  async countInvitedBy(telegramId: number | string): Promise<number> {
    return this.repo.count({
      where: { referredBy: String(telegramId) },
    });
  }

  // Atomically flips referral_credited from false to true. Returns true
  // only on the transition, so the caller can safely credit the
  // referrer exactly once even if approve is clicked twice or two of
  // this user's channels approve back-to-back.
  async markReferralCredited(telegramId: number | string): Promise<boolean> {
    const res = await this.repo
      .createQueryBuilder()
      .update(User)
      .set({ referralCredited: true })
      .where('telegram_id = :id AND referral_credited = false', {
        id: String(telegramId),
      })
      .execute();
    return (res.affected ?? 0) > 0;
  }

  async creditEarning(
    telegramId: number | string,
    amount: number,
  ): Promise<void> {
    if (!(amount > 0)) return;
    await this.dataSource.transaction(async (m) => {
      await m
        .createQueryBuilder()
        .update(User)
        .set({
          walletBalance: () => `wallet_balance + ${amount}`,
          totalEarned: () => `total_earned + ${amount}`,
        })
        .where('telegram_id = :id', { id: String(telegramId) })
        .execute();
    });
  }

  async holdForWithdrawal(
    telegramId: number | string,
    amount: number,
  ): Promise<boolean> {
    return this.dataSource.transaction(async (m) => {
      const result = await m
        .createQueryBuilder()
        .update(User)
        .set({ walletBalance: () => `wallet_balance - ${amount}` })
        .where('telegram_id = :id AND wallet_balance >= :amount', {
          id: String(telegramId),
          amount,
        })
        .execute();
      return (result.affected ?? 0) > 0;
    });
  }

  async refundWithdrawal(
    telegramId: number | string,
    amount: number,
  ): Promise<void> {
    await this.repo
      .createQueryBuilder()
      .update(User)
      .set({ walletBalance: () => `wallet_balance + ${amount}` })
      .where('telegram_id = :id', { id: String(telegramId) })
      .execute();
  }

  // Admin op: adds `amount` to the user's hold_balance and to
  // total_earned (since the user has now "earned" this ad payment,
  // it just isn't withdrawable until released). Returns true iff a
  // row was updated.
  async addToHold(
    telegramId: number | string,
    amount: number,
  ): Promise<boolean> {
    if (!(amount > 0)) return false;
    const res = await this.dataSource.transaction(async (m) => {
      return m
        .createQueryBuilder()
        .update(User)
        .set({
          holdBalance: () => `hold_balance + ${amount}`,
          totalEarned: () => `total_earned + ${amount}`,
        })
        .where('telegram_id = :id', { id: String(telegramId) })
        .execute();
    });
    return (res.affected ?? 0) > 0;
  }

  // Admin op: atomically moves up to `amount` from hold_balance into
  // wallet_balance. Guarded by hold_balance >= amount so no partial
  // release is possible. Returns true iff the transfer occurred.
  async releaseHold(
    telegramId: number | string,
    amount: number,
  ): Promise<boolean> {
    if (!(amount > 0)) return false;
    return this.dataSource.transaction(async (m) => {
      const res = await m
        .createQueryBuilder()
        .update(User)
        .set({
          holdBalance: () => `hold_balance - ${amount}`,
          walletBalance: () => `wallet_balance + ${amount}`,
        })
        .where('telegram_id = :id AND hold_balance >= :amount', {
          id: String(telegramId),
          amount,
        })
        .execute();
      return (res.affected ?? 0) > 0;
    });
  }

  async countAll(): Promise<number> {
    return this.repo.count();
  }

  async listPaginated(
    page: number,
    pageSize: number,
  ): Promise<{ rows: User[]; total: number }> {
    const [rows, total] = await this.repo.findAndCount({
      order: { id: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { rows, total };
  }

  async leaderboard(limit: number): Promise<LeaderboardRow[]> {
    const rows = await this.repo.query(
      `SELECT u.telegram_id AS "telegramId",
              u.username     AS "username",
              u.total_earned AS "totalEarned",
              COALESCE(c.cnt, 0)::int AS "channelCount"
         FROM users u
         LEFT JOIN (
           SELECT owner_telegram_id, COUNT(*)::int AS cnt
             FROM channels
            GROUP BY owner_telegram_id
         ) c ON c.owner_telegram_id = u.telegram_id
        ORDER BY u.total_earned DESC, u.id ASC
        LIMIT $1`,
      [limit],
    );
    return rows;
  }
}
