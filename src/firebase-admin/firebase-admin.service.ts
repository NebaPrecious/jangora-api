import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, DecodedIdToken } from 'firebase-admin/auth';

import { normalizeFirebasePrivateKey } from './private-key';

@Injectable()
export class FirebaseAdminService {
  constructor(private readonly configService: ConfigService) {
    const projectId = this.configService.get<string>('firebase.projectId');
    const clientEmail = this.configService.get<string>('firebase.clientEmail');
    const privateKey = this.configService.get<string>('firebase.privateKey');

    if (!projectId || !clientEmail || !privateKey) {
      throw new Error('Firebase Admin environment variables are not set.');
    }

    if (!getApps().length) {
      initializeApp({
        credential: cert({
          projectId,
          clientEmail,
          privateKey: normalizeFirebasePrivateKey(privateKey),
        }),
      });
    }
  }

  async verifyIdToken(idToken: string): Promise<DecodedIdToken> {
    try {
      const auth = getAuth(getApp());
      return await auth.verifyIdToken(idToken);
    } catch (error) {
      if (this.isTransientVerificationError(error)) {
        throw new ServiceUnavailableException("We couldn't connect right now. Please try again.");
      }

      throw new UnauthorizedException('Authentication token could not be verified.');
    }
  }

  async deleteUser(firebaseUid: string): Promise<void> {
    try {
      const auth = getAuth(getApp());
      await auth.deleteUser(firebaseUid);
    } catch (error) {
      const code = this.getErrorField(error, 'code').toLowerCase();
      const errorInfoCode = this.getNestedErrorCode(error).toLowerCase();

      if (code.includes('user-not-found') || errorInfoCode.includes('user-not-found')) {
        return;
      }

      if (this.isTransientVerificationError(error)) {
        throw new ServiceUnavailableException("We couldn't delete this account right now. Please try again.");
      }

      throw error;
    }
  }

  private isTransientVerificationError(error: unknown): boolean {
    const code = this.getErrorField(error, 'code').toLowerCase();
    const message = this.getErrorField(error, 'message').toLowerCase();
    const causeCode = this.getNestedErrorCode(error).toLowerCase();
    const combined = `${code} ${message} ${causeCode}`;

    return [
      'etimedout',
      'econnreset',
      'econnrefused',
      'enotfound',
      'eai_again',
      'socket hang up',
      'network',
      'timeout',
      'timed out',
    ].some((signature) => combined.includes(signature));
  }

  private getErrorField(error: unknown, field: 'code' | 'message'): string {
    if (typeof error === 'object' && error !== null && field in error) {
      const value = (error as Record<string, unknown>)[field];
      return typeof value === 'string' ? value : '';
    }

    return '';
  }

  private getNestedErrorCode(error: unknown): string {
    if (typeof error !== 'object' || error === null || !('errorInfo' in error)) {
      return '';
    }

    const errorInfo = (error as { errorInfo?: { code?: unknown } }).errorInfo;
    return typeof errorInfo?.code === 'string' ? errorInfo.code : '';
  }
}
