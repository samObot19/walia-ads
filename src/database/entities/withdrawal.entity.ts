import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type WithdrawalStatus = 'pending' | 'approved' | 'rejected';

@Entity('withdrawals')
export class Withdrawal {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'bigint', name: 'user_telegram_id' })
  userTelegramId: string;

  @Column({ type: 'numeric', precision: 12, scale: 2 })
  amount: string;

  @Index()
  @Column({ type: 'text', default: 'pending' })
  status: WithdrawalStatus;

  @Column({ type: 'text', nullable: true })
  proof: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
