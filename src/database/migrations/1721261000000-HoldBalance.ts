import { MigrationInterface, QueryRunner } from 'typeorm';

// Adds hold_balance: money credited to a user while an ad campaign
// runs on their channel. Not withdrawable — must be released to
// wallet_balance by an admin when the campaign ends.
// The bootstrap in main.ts runs this idempotently; this file exists
// for record-keeping and clean re-inits.
export class HoldBalance1721261000000 implements MigrationInterface {
  name = 'HoldBalance1721261000000';

  public async up(qr: QueryRunner): Promise<void> {
    await qr.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "hold_balance" NUMERIC(12,2) NOT NULL DEFAULT 0`,
    );
  }

  public async down(qr: QueryRunner): Promise<void> {
    await qr.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "hold_balance"`);
  }
}
