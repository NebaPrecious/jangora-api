import { ExecutionContext, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import type { FirebaseAdminService } from '../firebase-admin/firebase-admin.service';
import { FirebaseAuthGuard } from './firebase-auth.guard';

jest.mock('firebase-admin/app', () => ({
  cert: jest.fn(),
  getApp: jest.fn(),
  getApps: jest.fn(() => [{}]),
  initializeApp: jest.fn(),
}));

jest.mock('firebase-admin/auth', () => ({
  getAuth: jest.fn(),
}));

describe('FirebaseAuthGuard', () => {
  const firebaseAdminService = {
    verifyIdToken: jest.fn(),
  } as unknown as jest.Mocked<Pick<FirebaseAdminService, 'verifyIdToken'>>;
  let guard: FirebaseAuthGuard;

  beforeEach(() => {
    firebaseAdminService.verifyIdToken.mockReset();
    guard = new FirebaseAuthGuard(firebaseAdminService as unknown as FirebaseAdminService);
  });

  it('attaches the decoded Firebase token for a valid bearer token', async () => {
    const request = { headers: { authorization: 'Bearer valid-token' } };
    firebaseAdminService.verifyIdToken.mockResolvedValue({ uid: 'firebase-uid' } as never);

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);

    expect(firebaseAdminService.verifyIdToken).toHaveBeenCalledWith('valid-token');
    expect(request).toEqual(expect.objectContaining({ user: { uid: 'firebase-uid' } }));
  });

  it('rejects a missing bearer token with a controlled 401', async () => {
    await expect(guard.canActivate(createContext({ headers: {} }))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a malformed bearer token with a controlled 401', async () => {
    await expect(
      guard.canActivate(createContext({ headers: { authorization: 'Basic not-a-bearer-token' } })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('returns a controlled 401 for invalid Firebase tokens', async () => {
    firebaseAdminService.verifyIdToken.mockRejectedValue(new UnauthorizedException('Authentication token could not be verified.'));

    await expect(
      guard.canActivate(createContext({ headers: { authorization: 'Bearer invalid-token' } })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('returns a controlled service error for transient Firebase verification failures', async () => {
    firebaseAdminService.verifyIdToken.mockRejectedValue(
      new ServiceUnavailableException("We couldn't connect right now. Please try again."),
    );

    await expect(
      guard.canActivate(createContext({ headers: { authorization: 'Bearer valid-token' } })),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  function createContext(request: { headers: Record<string, string> }): ExecutionContext {
    return {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as ExecutionContext;
  }
});
