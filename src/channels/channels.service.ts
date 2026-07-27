import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Channel, ChannelStatus } from '../database/entities/channel.entity';

@Injectable()
export class ChannelsService {
  private static readonly PAGE_SIZE = 10;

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
      status: 'pending',
    });
    return this.repo.save(entity);
  }

  async findById(id: number): Promise<Channel | null> {
    return this.repo.findOne({ where: { id } });
  }

  // Approves atomically: only flips pending → approved and returns the
  // updated row on the transition. Returns null if the row is missing
  // or is already in a terminal state (prevents double-crediting on
  // duplicate button clicks).
  async approve(id: number): Promise<Channel | null> {
    const res = await this.repo
      .createQueryBuilder()
      .update(Channel)
      .set({ status: 'approved' })
      .where('id = :id AND status = :status', { id, status: 'pending' })
      .execute();
    if ((res.affected ?? 0) === 0) return null;
    return this.repo.findOne({ where: { id } });
  }

  async reject(id: number): Promise<Channel | null> {
    const res = await this.repo
      .createQueryBuilder()
      .update(Channel)
      .set({ status: 'rejected' })
      .where('id = :id AND status = :status', { id, status: 'pending' })
      .execute();
    if ((res.affected ?? 0) === 0) return null;
    return this.repo.findOne({ where: { id } });
  }

  async listByStatus(
    status: ChannelStatus,
    page: number,
  ): Promise<{
    rows: Channel[];
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  }> {
    const pageSize = ChannelsService.PAGE_SIZE;
    const p = Math.max(1, Math.floor(page));
    const [rows, total] = await this.repo.findAndCount({
      where: { status },
      order: { createdAt: 'ASC' },
      skip: (p - 1) * pageSize,
      take: pageSize,
    });
    return {
      rows,
      page: p,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async countByStatus(status: ChannelStatus): Promise<number> {
    return this.repo.count({ where: { status } });
  }

  async countApprovedForUser(telegramId: number | string): Promise<number> {
    return this.repo.count({
      where: {
        ownerTelegramId: String(telegramId),
        status: 'approved',
      },
    });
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
