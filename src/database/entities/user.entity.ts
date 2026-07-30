import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ type: 'bigint', name: 'telegram_id' })
  telegramId: string;

  @Column({ type: 'text', nullable: true })
  username: string | null;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'wallet_balance',
    default: 0,
  })
  walletBalance: string;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'total_earned',
    default: 0,
  })
  totalEarned: string;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'hold_balance',
    default: 0,
  })
  holdBalance: string;

  @Index({ unique: true })
  @Column({ type: 'text', name: 'promo_code' })
  promoCode: string;

  @Index()
  @Column({ type: 'bigint', name: 'referred_by', nullable: true })
  referredBy: string | null;

  @Column({ type: 'boolean', name: 'referral_credited', default: false })
  referralCredited: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
