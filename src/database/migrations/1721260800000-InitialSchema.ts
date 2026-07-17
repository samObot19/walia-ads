import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1721260800000 implements MigrationInterface {
  name = 'InitialSchema1721260800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "users" (
        "id" SERIAL PRIMARY KEY,
        "telegram_id" BIGINT NOT NULL,
        "username" TEXT,
        "wallet_balance" NUMERIC(12,2) NOT NULL DEFAULT 0,
        "total_earned" NUMERIC(12,2) NOT NULL DEFAULT 0,
        "promo_code" TEXT NOT NULL,
        "referred_by" BIGINT,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_users_telegram_id" ON "users" ("telegram_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_users_promo_code" ON "users" ("promo_code")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_users_referred_by" ON "users" ("referred_by")`,
    );

    await queryRunner.query(`
      CREATE TABLE "channels" (
        "id" SERIAL PRIMARY KEY,
        "owner_telegram_id" BIGINT NOT NULL,
        "channel_identifier" TEXT NOT NULL,
        "channel_title" TEXT NOT NULL,
        "member_count" INTEGER NOT NULL,
        "status" TEXT NOT NULL DEFAULT 'approved',
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT "FK_channels_owner"
          FOREIGN KEY ("owner_telegram_id")
          REFERENCES "users" ("telegram_id")
          ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_channels_owner_telegram_id" ON "channels" ("owner_telegram_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "withdrawals" (
        "id" SERIAL PRIMARY KEY,
        "user_telegram_id" BIGINT NOT NULL,
        "amount" NUMERIC(12,2) NOT NULL,
        "status" TEXT NOT NULL DEFAULT 'pending',
        "proof" TEXT,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT "FK_withdrawals_user"
          FOREIGN KEY ("user_telegram_id")
          REFERENCES "users" ("telegram_id")
          ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_withdrawals_user_telegram_id" ON "withdrawals" ("user_telegram_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_withdrawals_status" ON "withdrawals" ("status")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_withdrawals_status"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_withdrawals_user_telegram_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "withdrawals"`);

    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_channels_owner_telegram_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "channels"`);

    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_users_referred_by"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_users_promo_code"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_users_telegram_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "users"`);
  }
}
