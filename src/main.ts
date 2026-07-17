import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { config as loadEnv } from 'dotenv';
import { getBotToken } from 'nestjs-telegraf';
import { Telegraf } from 'telegraf';
import { AppModule } from './app.module';

async function bootstrap() {
  loadEnv();
  const log = new Logger('bootstrap');

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: false,
  });

  const config = app.get(ConfigService);
  const bot = app.get<Telegraf>(getBotToken());

  const webhookUrl = config.getOrThrow<string>('webhookUrl');
  const webhookPath = config.getOrThrow<string>('webhookPath');
  const port = config.getOrThrow<number>('port');
  const secretToken = config.get<string | null>('webhookSecretToken');

  const cbOptions = secretToken ? { secretToken } : undefined;
  app.use(webhookPath, bot.webhookCallback(webhookPath, cbOptions));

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
