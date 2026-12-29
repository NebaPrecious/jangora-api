import request from 'supertest';
import type { App } from 'supertest/types';
import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(appController.getHello()).toBe('Hello World!');
    });
  });

  describe('health', () => {
    it('returns status ok', () => {
      expect(appController.getHealth()).toEqual({ status: 'ok' });
    });
  });
});

describe('GET /health (HTTP)', () => {
  it('answers 200 {status:"ok"} without an Authorization header', async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [AppController], providers: [AppService] }).compile();
    const app = moduleRef.createNestApplication();
    await app.init();

    try {
      await request(app.getHttpServer() as App).get('/health').expect(200).expect({ status: 'ok' });
    } finally {
      await app.close();
    }
  });
});
