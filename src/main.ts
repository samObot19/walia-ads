import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { config as loadEnv } from 'dotenv';
import { getBotToken } from 'nestjs-telegraf';
import { Telegraf } from 'telegraf';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module';

async function ensureSchema(ds: DataSource, log: Logger): Promise<void> {
  // Additive, idempotent schema bump for changes we ship without an
  // out-of-band migration step. Safe to run on every boot.
  await ds.query(
    `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "referral_credited" BOOLEAN NOT NULL DEFAULT false`,
  );
  // Legacy safeguard: users referred under the old flow were already
  // credited at /start, so mark them credited so approval doesn't
  // credit the referrer a second time. Runs only once — subsequent
  // updates are no-ops because new rows go through the new flow with
  // referral_credited already set correctly.
  const legacy = await ds.query(
    `UPDATE "users" SET "referral_credited" = true
       WHERE "referred_by" IS NOT NULL AND "referral_credited" = false`,
  );
  const affected = Array.isArray(legacy) ? legacy[1] : undefined;
  if (typeof affected === 'number' && affected > 0) {
    log.log(`Marked ${affected} legacy referred users as already credited.`);
  }
  await ds.query(
    `ALTER TABLE "channels" ALTER COLUMN "status" SET DEFAULT 'pending'`,
  );
  await ds.query(
    `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "hold_balance" NUMERIC(12,2) NOT NULL DEFAULT 0`,
  );
}

async function bootstrap() {
  loadEnv();
  const log = new Logger('bootstrap');

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: false,
  });

  const config = app.get(ConfigService);
  const bot = app.get<Telegraf>(getBotToken());
  const dataSource = app.get(DataSource);
  await ensureSchema(dataSource, log);

  const webhookUrl = config.getOrThrow<string>('webhookUrl');
  const webhookPath = config.getOrThrow<string>('webhookPath');
  const port = config.getOrThrow<number>('port');
  const secretToken = config.get<string | null>('webhookSecretToken');

  const cbOptions = secretToken ? { secretToken } : undefined;
  // Mount the webhook without a path prefix so Telegraf sees the full req.url
  // and can match `webhookPath` itself. Mounting with a prefix would cause
  // Express to strip it, leaving req.url = "/" and every POST would 404.
  app.use(bot.webhookCallback(webhookPath, cbOptions));

  app.enableShutdownHooks();
  await app.listen(port, '0.0.0.0');

  const fullUrl = webhookUrl + webhookPath;
  await bot.telegram.setWebhook(fullUrl, {
    secret_token: secretToken ?? undefined,
  });

  log.log(`Webhook set to ${fullUrl}`);
  log.log(`HTTP server listening on 0.0.0.0:${port}`);
}

bootstrap().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Fatal bootstrap error:', err);
  process.exit(1);
});
