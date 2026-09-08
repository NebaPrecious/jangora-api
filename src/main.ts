import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.enableCors({
    origin: ['http://localhost:8100', 'http://localhost:4200'],
    credentials: true,
  });

  await app.listen(3000);
}
bootstrap().catch((error: unknown) => {
  console.error('Failed to start Jangora API:', error);
  process.exit(1);
});
