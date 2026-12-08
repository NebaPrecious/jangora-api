import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';

import { FirebaseAdminService } from '../firebase-admin/firebase-admin.service';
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
  };
  const request = { user: { uid: 'firebase-uid' } } as any;
  const id = '11111111-1111-4111-8111-111111111111';

  beforeEach(async () => {
    jest.resetAllMocks();
    usersService.findByFirebaseUid.mockResolvedValue(user);

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ChatbotController],
      providers: [
        { provide: UsersService, useValue: usersService },
        { provide: ChatbotService, useValue: chatbotService },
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
    await expect(controller.sendMessage(request, id, { content: '   ' })).rejects.toBeInstanceOf(BadRequestException);
    expect(chatbotService.sendMessageForUser).not.toHaveBeenCalled();
  });

  it('rejects a message that is too long', async () => {
    await expect(controller.sendMessage(request, id, { content: 'a'.repeat(2001) })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('trims and forwards a valid message', async () => {
    chatbotService.sendMessageForUser.mockResolvedValue({ id: 'msg-id', content: 'Sure!' });

    await expect(controller.sendMessage(request, id, { content: '  How can I save more?  ' })).resolves.toEqual({
      id: 'msg-id',
      content: 'Sure!',
    });
    expect(chatbotService.sendMessageForUser).toHaveBeenCalledWith(user, id, 'How can I save more?');
  });

  it('throws when the authenticated user has not been synchronized', async () => {
    usersService.findByFirebaseUid.mockResolvedValue(null);

    await expect(controller.createSession(request)).rejects.toBeInstanceOf(NotFoundException);
  });
});
