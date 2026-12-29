import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { buildCorsOrigins } from './config/cors';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Profile photos arrive as base64 data URLs (up to 300 KB decoded), above Express's 100 KB default.
  app.useBodyParser('json', { limit: '1mb' });

  app.enableCors({
    // Local dev servers and the native app shells, plus the exact origins listed in ALLOWED_ORIGINS
    // (comma-separated, e.g. the hosted web app's domain).
    origin: buildCorsOrigins(process.env),
    credentials: true,
  });

  // Hosting platforms (Railway) provide the port in PORT; 3000 locally.
  const port = parseInt(process.env.PORT || '3000', 10);
  await app.listen(port);
}
bootstrap().catch((error: unknown) => {
  console.error('Failed to start Jangora API:', error);
  process.exit(1);
});
