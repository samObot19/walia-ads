import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Channel } from '../database/entities/channel.entity';

@Injectable()
export class ChannelsService {
  constructor(
    @InjectRepository(Channel)
    private readonly repo: Repository<Channel>,
  ) {}

  async create(input: {
    ownerTelegramId: number | string;
    channelIdentifier: string;
    channelTitle: string;
    memberCount: number;
  }): Promise<Channel> {
    const entity = this.repo.create({
      ownerTelegramId: String(input.ownerTelegramId),
      channelIdentifier: input.channelIdentifier,
      channelTitle: input.channelTitle,
      memberCount: input.memberCount,
      status: 'approved',
    });
    return this.repo.save(entity);
  }

  async findForUser(telegramId: number | string): Promise<Channel[]> {
    return this.repo.find({
      where: { ownerTelegramId: String(telegramId) },
      order: { createdAt: 'DESC' },
    });
  }

  async countForUser(telegramId: number | string): Promise<number> {
    return this.repo.count({
      where: { ownerTelegramId: String(telegramId) },
    });
  }

  async existsForUser(
    telegramId: number | string,
    channelIdentifier: string,
  ): Promise<boolean> {
    const c = await this.repo.count({
      where: {
        ownerTelegramId: String(telegramId),
        channelIdentifier,
      },
    });
    return c > 0;
  }

  async countAll(): Promise<number> {
    return this.repo.count();
  }

  async countsByUser(
    telegramIds: string[],
  ): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (telegramIds.length === 0) return map;
    const rows: Array<{ owner: string; cnt: string }> = await this.repo
      .createQueryBuilder('c')
      .select('c.owner_telegram_id', 'owner')
      .addSelect('COUNT(*)', 'cnt')
      .where('c.owner_telegram_id IN (:...ids)', { ids: telegramIds })
      .groupBy('c.owner_telegram_id')
      .getRawMany();
    for (const r of rows) {
      map.set(String(r.owner), Number(r.cnt));
    }
    return map;
  }
}
