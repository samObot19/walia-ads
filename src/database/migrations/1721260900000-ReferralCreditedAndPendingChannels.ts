import { MigrationInterface, QueryRunner } from 'typeorm';

// Adds the referral_credited flag used to prevent double-crediting a
// referrer, and switches the channel status default from 'approved' to
// 'pending' so newly registered channels require admin approval.
// The bootstrap in main.ts runs the same statements idempotently so
// this file exists mainly for record-keeping and re-initialisation.
export class ReferralCreditedAndPendingChannels1721260900000
  implements MigrationInterface
{
  name = 'ReferralCreditedAndPendingChannels1721260900000';

  public async up(qr: QueryRunner): Promise<void> {
    await qr.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "referral_credited" BOOLEAN NOT NULL DEFAULT false`,
    );
    // Legacy safeguard: existing referred users were already credited at
    // /start under the old flow, so mark them credited to prevent
    // re-crediting when their channel gets approved.
    await qr.query(
      `UPDATE "users" SET "referral_credited" = true WHERE "referred_by" IS NOT NULL`,
    );
    await qr.query(
      `ALTER TABLE "channels" ALTER COLUMN "status" SET DEFAULT 'pending'`,
    );
  }

  public async down(qr: QueryRunner): Promise<void> {
    await qr.query(
      `ALTER TABLE "channels" ALTER COLUMN "status" SET DEFAULT 'approved'`,
    );
    await qr.query(
      `ALTER TABLE "users" DROP COLUMN IF EXISTS "referral_credited"`,
    );
  }
}
