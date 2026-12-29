import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';

import { UserPreferencesService } from '../user-preferences/user-preferences.service';
import { ANTHROPIC_CLIENT } from './anthropic-client.provider';
import { DailyTipService } from './daily-tip.service';
import { DailyTip } from './entities/daily-tip.entity';
import { FinancialContextService } from './financial-context.service';

describe('DailyTipService', () => {
  let service: DailyTipService;
  const user = { id: 'user-id' } as any;
  const insertChain = { insert: jest.fn(), into: jest.fn(), values: jest.fn(), orIgnore: jest.fn(), execute: jest.fn() };
  const tipsRepository = { findOne: jest.fn(), createQueryBuilder: jest.fn() };
  const financialContextService = { buildForUser: jest.fn() };
  const userPreferencesService = { getLanguageForUser: jest.fn() };
  const anthropic = { messages: { create: jest.fn() } };

  beforeEach(async () => {
    jest.resetAllMocks();
    Object.values(insertChain).forEach((fn) => fn.mockReturnValue(insertChain));
    tipsRepository.createQueryBuilder.mockReturnValue(insertChain);
    userPreferencesService.getLanguageForUser.mockResolvedValue('en');

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DailyTipService,
        { provide: getRepositoryToken(DailyTip), useValue: tipsRepository },
        { provide: FinancialContextService, useValue: financialContextService },
        { provide: UserPreferencesService, useValue: userPreferencesService },
        { provide: ConfigService, useValue: { get: jest.fn().mockReturnValue('test-model') } },
        { provide: ANTHROPIC_CLIENT, useValue: anthropic },
      ],
    }).compile();

    service = module.get(DailyTipService);
  });

  it('returns the saved tip without calling Claude again the same day', async () => {
    tipsRepository.findOne.mockResolvedValue({ content: 'Keep it up.' });

    await expect(service.getTipForUser(user, '2026-12-08')).resolves.toEqual({ date: '2026-12-08', tip: 'Keep it up.' });
    expect(anthropic.messages.create).not.toHaveBeenCalled();
  });

  it('looks up the saved tip in the user\'s current language, so switching language gets a new tip', async () => {
    userPreferencesService.getLanguageForUser.mockResolvedValue('fr');
    tipsRepository.findOne.mockResolvedValue({ content: 'Continuez ainsi.' });

    await service.getTipForUser(user, '2026-12-08');

    expect(tipsRepository.findOne).toHaveBeenCalledWith({ where: { userId: 'user-id', date: '2026-12-08', language: 'fr' } });
  });

  it('returns no tip, without calling Claude, when the user has no data yet', async () => {
    tipsRepository.findOne.mockResolvedValue(null);
    financialContextService.buildForUser.mockResolvedValue({ text: '', hasData: false });

    await expect(service.getTipForUser(user, '2026-12-08')).resolves.toEqual({ date: '2026-12-08', tip: null });
    expect(anthropic.messages.create).not.toHaveBeenCalled();
  });

  it('writes, saves and returns a new tip from the user data', async () => {
    tipsRepository.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ content: 'You saved 5000 XAF.' });
    financialContextService.buildForUser.mockResolvedValue({ text: 'Total saved: 5000.', hasData: true });
    anthropic.messages.create.mockResolvedValue({ content: [{ type: 'text', text: '  You saved\n5000 XAF.  ' }] });

    const result = await service.getTipForUser(user, '2026-12-08');

    expect(result).toEqual({ date: '2026-12-08', tip: 'You saved 5000 XAF.' });
    expect(insertChain.values).toHaveBeenCalledWith({ userId: 'user-id', date: '2026-12-08', language: 'en', content: 'You saved 5000 XAF.' });
    const args = anthropic.messages.create.mock.calls[0][0];
    expect(args.system).toContain('Total saved: 5000.');
    expect(args.messages[0].role).toBe('user');
  });

  it("asks Claude to write the tip in the user's language", async () => {
    tipsRepository.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ content: 'Bravo.' });
    financialContextService.buildForUser.mockResolvedValue({ text: 'Total saved: 5000.', hasData: true });
    userPreferencesService.getLanguageForUser.mockResolvedValue('fr');
    anthropic.messages.create.mockResolvedValue({ content: [{ type: 'text', text: 'Bravo.' }] });

    await service.getTipForUser(user, '2026-12-08');

    expect(anthropic.messages.create.mock.calls[0][0].system).toContain('Always write your reply in French');
  });

  it('returns no tip and saves nothing when Claude fails', async () => {
    tipsRepository.findOne.mockResolvedValue(null);
    financialContextService.buildForUser.mockResolvedValue({ text: 'data', hasData: true });
    anthropic.messages.create.mockRejectedValue(new Error('down'));

    await expect(service.getTipForUser(user, '2026-12-08')).resolves.toEqual({ date: '2026-12-08', tip: null });
    expect(insertChain.execute).not.toHaveBeenCalled();
  });
});
