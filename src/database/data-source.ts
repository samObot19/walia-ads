import 'reflect-metadata';
import { config as loadEnv } from 'dotenv';
import { DataSource } from 'typeorm';
import { Channel } from './entities/channel.entity';
import { User } from './entities/user.entity';
import { Withdrawal } from './entities/withdrawal.entity';

loadEnv();

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error('DATABASE_URL is required to construct the TypeORM DataSource');
}

export const AppDataSource = new DataSource({
  type: 'postgres',
  url,
  entities: [User, Channel, Withdrawal],
  migrations: [__dirname + '/migrations/*.{ts,js}'],
  migrationsTableName: 'typeorm_migrations',
  synchronize: false,
  logging: false,
});
