import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export type ChannelStatus = 'pending' | 'approved' | 'rejected';

@Entity('channels')
export class Channel {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'bigint', name: 'owner_telegram_id' })
  ownerTelegramId: string;

  @Column({ type: 'text', name: 'channel_identifier' })
  channelIdentifier: string;

  @Column({ type: 'text', name: 'channel_title' })
  channelTitle: string;

  @Column({ type: 'integer', name: 'member_count' })
  memberCount: number;

  @Column({ type: 'text', default: 'approved' })
  status: ChannelStatus;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
