import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';

import { CategoriesService } from '../categories/categories.service';
import { FirebaseAdminService } from '../firebase-admin/firebase-admin.service';
import { UserPreferencesService } from '../user-preferences/user-preferences.service';
import { UsersService } from '../users/users.service';
import { ChatbotController } from './chatbot.controller';
import { ChatbotService } from './chatbot.service';

jest.mock('firebase-admin/auth', () => ({
  getAuth: jest.fn(),
}));

describe('ChatbotController', () => {
  let controller: ChatbotController;
  const user = { id: 'user-id', firebaseUid: 'firebase-uid' };
  const usersService = {
    findByFirebaseUid: jest.fn(),
  };
  const chatbotService = {
    createSessionForUser: jest.fn(),
    listSessionsForUser: jest.fn(),
    getSessionForUser: jest.fn(),
    deleteSessionForUser: jest.fn(),
    sendMessageForUser: jest.fn(),
    scanReceiptForUser: jest.fn(),
    saveReceiptForUser: jest.fn(),
  };
  const userPreferencesService = { getForUser: jest.fn() };
  const request = { user: { uid: 'firebase-uid' } } as any;
  const id = '11111111-1111-4111-8111-111111111111';
  const categoriesRepository = { find: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    usersService.findByFirebaseUid.mockResolvedValue(user);
    categoriesRepository.find.mockResolvedValue([{ id: 'cat-1', userId: user.id, name: 'Church', nameKey: 'church', color: '#2A9D8F' }]);

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ChatbotController],
      providers: [
        { provide: UsersService, useValue: usersService },
        { provide: ChatbotService, useValue: chatbotService },
        { provide: UserPreferencesService, useValue: userPreferencesService },
        { provide: CategoriesService, useValue: new CategoriesService(categoriesRepository as any) },
        { provide: FirebaseAdminService, useValue: { verifyIdToken: jest.fn() } },
      ],
    }).compile();

    controller = module.get<ChatbotController>(ChatbotController);
  });

  it('creates a session for the authenticated user', async () => {
    chatbotService.createSessionForUser.mockResolvedValue({ id, userId: user.id });

    await expect(controller.createSession(request)).resolves.toEqual({ id, userId: user.id });
    expect(chatbotService.createSessionForUser).toHaveBeenCalledWith(user);
  });

  it('lists sessions for the authenticated user', async () => {
    chatbotService.listSessionsForUser.mockResolvedValue([{ id }]);

    await expect(controller.listSessions(request)).resolves.toEqual([{ id }]);
  });

  it('rejects an invalid session id before hitting the service', async () => {
    await expect(controller.getSession(request, 'not-a-uuid')).rejects.toBeInstanceOf(NotFoundException);
    expect(chatbotService.getSessionForUser).not.toHaveBeenCalled();
  });

  it('deletes a session and returns a confirmation message', async () => {
    chatbotService.deleteSessionForUser.mockResolvedValue(undefined);

    await expect(controller.deleteSession(request, id)).resolves.toEqual({ message: 'Chat session deleted successfully.' });
    expect(chatbotService.deleteSessionForUser).toHaveBeenCalledWith(user, id);
  });

  it('rejects an empty message', async () => {
    await expect(controller.sendMessage(request, id, { content: '   ' }, 'Africa/Douala')).rejects.toBeInstanceOf(BadRequestException);
    expect(chatbotService.sendMessageForUser).not.toHaveBeenCalled();
  });

  it('rejects a message that is too long', async () => {
    await expect(controller.sendMessage(request, id, { content: 'a'.repeat(2001) }, 'Africa/Douala')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('trims and forwards a valid message', async () => {
    chatbotService.sendMessageForUser.mockResolvedValue({ id: 'msg-id', content: 'Sure!' });

    await expect(controller.sendMessage(request, id, { content: '  How can I save more?  ' }, 'Africa/Douala')).resolves.toEqual({
      id: 'msg-id',
      content: 'Sure!',
    });
    expect(chatbotService.sendMessageForUser).toHaveBeenCalledWith(user, id, 'How can I save more?', 'Africa/Douala');
  });

  it('throws when the authenticated user has not been synchronized', async () => {
    usersService.findByFirebaseUid.mockResolvedValue(null);

    await expect(controller.createSession(request)).rejects.toBeInstanceOf(NotFoundException);
  });

  describe('receipts', () => {
    const photo = (overrides: Partial<{ mimetype: string; size: number; buffer: Buffer }> = {}) => ({
      buffer: Buffer.from('img'),
      mimetype: 'image/png',
      size: 3,
      ...overrides,
    });

    it('rejects a request without a photo', async () => {
      await expect(controller.scanReceipt(request, id, undefined)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects files that are not supported images', async () => {
      await expect(controller.scanReceipt(request, id, photo({ mimetype: 'application/pdf' }))).rejects.toThrow(
        'JPG, PNG, WEBP or GIF',
      );
    });

    it('rejects photos over 5 MB', async () => {
      await expect(controller.scanReceipt(request, id, photo({ size: 6 * 1024 * 1024 }))).rejects.toThrow('under 5 MB');
    });

    it('passes the photo and the preferred currency to the service', async () => {
      userPreferencesService.getForUser.mockResolvedValue({ preferredCurrency: 'usd' });
      chatbotService.scanReceiptForUser.mockResolvedValue({ ok: true });

      await controller.scanReceipt(request, id, photo());

      expect(chatbotService.scanReceiptForUser).toHaveBeenCalledWith(
        user,
        id,
        { buffer: expect.any(Buffer), mimetype: 'image/png' },
        'USD',
      );
    });

    it('validates the changes sent with a receipt save', async () => {
      await expect(controller.saveReceipt(request, id, id, { amount: '-3' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      await expect(controller.saveReceipt(request, id, id, { userId: 'x' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      await expect(controller.saveReceipt(request, id, 'not-a-uuid', {})).rejects.toBeInstanceOf(NotFoundException);
    });

    it('saves a receipt with cleaned-up changes', async () => {
      chatbotService.saveReceiptForUser.mockResolvedValue({ ok: true });

      await controller.saveReceipt(request, id, id, { amount: 2500, currency: 'xaf', category: 'transportation' });

      expect(chatbotService.saveReceiptForUser).toHaveBeenCalledWith(user, id, id, {
        amount: '2500.00',
        currency: 'XAF',
        category: 'Transportation',
      });
    });

    it("lets the user move a receipt to one of their own categories, but not to an unknown one", async () => {
      chatbotService.saveReceiptForUser.mockResolvedValue({ ok: true });

      await controller.saveReceipt(request, id, id, { category: 'CHURCH' });
      expect(chatbotService.saveReceiptForUser).toHaveBeenCalledWith(user, id, id, { category: 'Church' });

      await expect(controller.saveReceipt(request, id, id, { category: 'Gym' })).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
