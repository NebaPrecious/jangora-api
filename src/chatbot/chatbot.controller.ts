import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  PayloadTooLargeException,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';

import { FirebaseAuthGuard } from '../auth/firebase-auth.guard';
import { CategoriesService, CategoryResolver } from '../categories/categories.service';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import {
  rejectUnknownKeys,
  validateCurrencyCode,
  validateDateValue,
  validateMoneyAmount,
  validateOptionalNote,
  validateUuid,
} from '../common/input-validators';
import { NotifyAfter } from '../common/notify-after.decorator';
import { UserTimeZone } from '../common/time-zone';
import { UserPreferencesService } from '../user-preferences/user-preferences.service';
import { ChatbotService, ReceiptImageType, ReceiptSaveInput } from './chatbot.service';
import type { SendMessageDto } from './dto/send-message.dto';

const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
const RECEIPT_IMAGE_TYPES: ReceiptImageType[] = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const RECEIPT_FIELDS = ['amount', 'currency', 'category', 'date', 'note'];

/** The parts of an uploaded file (multer) this controller uses. */
interface UploadedImage {
  buffer: Buffer;
  mimetype: string;
  size: number;
}

interface AuthenticatedRequest extends Request {
  user: DecodedIdToken;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Controller('chat')
@UseGuards(FirebaseAuthGuard)
export class ChatbotController {
  constructor(
    private readonly chatbotService: ChatbotService,
    private readonly usersService: UsersService,
    private readonly userPreferencesService: UserPreferencesService,
    private readonly categoriesService: CategoriesService,
  ) {}

  @Post('sessions')
  async createSession(@Req() request: AuthenticatedRequest) {
    const user = await this.getAuthenticatedUser(request);
    return this.chatbotService.createSessionForUser(user);
  }

  @Get('sessions')
  async listSessions(@Req() request: AuthenticatedRequest) {
    const user = await this.getAuthenticatedUser(request);
    return this.chatbotService.listSessionsForUser(user);
  }

  @Get('sessions/:id')
  async getSession(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    const user = await this.getAuthenticatedUser(request);
    return this.chatbotService.getSessionForUser(user, this.validateId(id));
  }

  @Delete('sessions/:id')
  async deleteSession(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    const user = await this.getAuthenticatedUser(request);
    await this.chatbotService.deleteSessionForUser(user, this.validateId(id));
    return { message: 'Chat session deleted successfully.' };
  }

  @Post('sessions/:id/messages')
  async sendMessage(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: SendMessageDto,
    @UserTimeZone() timeZone: string,
  ) {
    const user = await this.getAuthenticatedUser(request);
    return this.chatbotService.sendMessageForUser(
      user,
      this.validateId(id),
      this.validateContent(body.content),
      timeZone,
    );
  }

  @Post('sessions/:id/receipt')
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: MAX_RECEIPT_BYTES, files: 1 } }))
  async scanReceipt(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @UploadedFile() file: UploadedImage | undefined,
  ) {
    const user = await this.getAuthenticatedUser(request);
    const sessionId = this.validateId(id);

    if (!file?.buffer?.length) {
      throw new BadRequestException('Please choose a receipt photo.');
    }

    if (file.size > MAX_RECEIPT_BYTES) {
      throw new PayloadTooLargeException('That photo is too large. Please use one under 5 MB.');
    }

    if (!RECEIPT_IMAGE_TYPES.includes(file.mimetype as ReceiptImageType)) {
      throw new BadRequestException('Please use a JPG, PNG, WEBP or GIF photo.');
    }

    const preferences = await this.userPreferencesService.getForUser(user);
    return this.chatbotService.scanReceiptForUser(
      user,
      sessionId,
      { buffer: file.buffer, mimetype: file.mimetype as ReceiptImageType },
      (preferences.preferredCurrency || 'XAF').toUpperCase(),
    );
  }

  @NotifyAfter('budget')
  @Post('sessions/:id/messages/:messageId/receipt/save')
  async saveReceipt(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('messageId') messageId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const user = await this.getAuthenticatedUser(request);
    return this.chatbotService.saveReceiptForUser(
      user,
      this.validateId(id),
      validateUuid(messageId, 'Receipt was not found.'),
      this.validateReceiptChanges(body, await this.categoriesService.resolverForUser(user)),
    );
  }

  /** The category may be a built-in one or one of the user's own (any case; stored canonically). */
  private validateReceiptChanges(body: Record<string, unknown> | undefined, resolveCategory: CategoryResolver): ReceiptSaveInput {
    rejectUnknownKeys(body, RECEIPT_FIELDS, 'Unsupported receipt field was provided.');
    const changes: ReceiptSaveInput = {};

    if (body?.amount !== undefined) changes.amount = validateMoneyAmount(body.amount);
    if (body?.currency !== undefined) changes.currency = validateCurrencyCode(body.currency);
    if (body?.category !== undefined) changes.category = resolveCategory(body.category);
    if (body?.date !== undefined) changes.date = validateDateValue(body.date, 'Please choose a valid expense date.');
    if (body?.note !== undefined) changes.note = validateOptionalNote(body.note, 'Expense note');

    return changes;
  }

  private async getAuthenticatedUser(request: AuthenticatedRequest): Promise<User> {
    const user = await this.usersService.findByFirebaseUid(request.user.uid);

    if (!user) {
      throw new NotFoundException('Authenticated user has not been synchronized.');
    }

    return user;
  }

  private validateId(id: string): string {
    if (!UUID_PATTERN.test(id)) {
      throw new NotFoundException('Chat session was not found.');
    }

    return id;
  }

  private validateContent(value: unknown): string {
    if (typeof value !== 'string') {
      throw new BadRequestException('Please enter a message.');
    }

    const content = value.trim();

    if (!content) {
      throw new BadRequestException('Please enter a message.');
    }

    if (content.length > 2000) {
      throw new BadRequestException('Message must be 2000 characters or fewer.');
    }

    return content;
  }
}
