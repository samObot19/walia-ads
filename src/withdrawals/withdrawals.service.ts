import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Withdrawal, WithdrawalStatus } from '../database/entities/withdrawal.entity';
import { UsersService } from '../users/users.service';

@Injectable()
export class WithdrawalsService {
  constructor(
    @InjectRepository(Withdrawal)
    private readonly repo: Repository<Withdrawal>,
    private readonly users: UsersService,
  ) {}

  async create(
    telegramId: number | string,
    amount: number,
  ): Promise<Withdrawal | null> {
    const held = await this.users.holdForWithdrawal(telegramId, amount);
    if (!held) return null;
    const w = this.repo.create({
      userTelegramId: String(telegramId),
      amount: amount.toFixed(2),
      status: 'pending',
      proof: null,
    });
    return this.repo.save(w);
  }

  async findById(id: number): Promise<Withdrawal | null> {
    return this.repo.findOne({ where: { id } });
  }

  async approve(id: number): Promise<Withdrawal | null> {
    const w = await this.repo.findOne({ where: { id } });
    if (!w || w.status !== 'pending') return null;
    w.status = 'approved';
    return this.repo.save(w);
  }

  async reject(id: number): Promise<Withdrawal | null> {
    const w = await this.repo.findOne({ where: { id } });
    if (!w || w.status !== 'pending') return null;
    w.status = 'rejected';
    await this.repo.save(w);
    await this.users.refundWithdrawal(w.userTelegramId, Number(w.amount));
    return w;
  }

  async setProof(id: number, proof: string): Promise<Withdrawal | null> {
    const w = await this.repo.findOne({ where: { id } });
    if (!w) return null;
    w.proof = proof;
    return this.repo.save(w);
  }

  async countByStatus(status: WithdrawalStatus): Promise<number> {
    return this.repo.count({ where: { status } });
  }
}
