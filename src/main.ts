import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Profile photos arrive as base64 data URLs (up to 300 KB decoded), above Express's 100 KB default.
  app.useBodyParser('json', { limit: '1mb' });

  app.enableCors({
    // Any local dev server port (ng serve falls back to 4201, 4202… when 4200 is busy) and the native app shells.
    origin: [
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
      'capacitor://localhost',
      'ionic://localhost',
    ],
    credentials: true,
  });

  await app.listen(3000);
}
bootstrap().catch((error: unknown) => {
  console.error('Failed to start Jangora API:', error);
  process.exit(1);
});
