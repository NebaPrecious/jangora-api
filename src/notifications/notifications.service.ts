import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';

import { UserPreferencesService } from '../user-preferences/user-preferences.service';
import { User } from '../users/entities/user.entity';
import { Notification } from './entities/notification.entity';
import { NotificationType } from './notification-types';

export interface NotifyInput {
  type: NotificationType;
  title: string;
  body: string;
  /** App screen to open when tapped, e.g. "/budget". */
  route?: string | null;
  /** Same key = same event, so it is only ever delivered once per user. */
  dedupeKey: string;
}

export interface NotificationListResult {
  data: Notification[];
  meta: { page: number; limit: number; total: number; totalPages: number; unreadCount: number };
}

@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(Notification)
    private readonly notificationsRepository: Repository<Notification>,
    private readonly userPreferencesService: UserPreferencesService,
  ) {}

  /**
   * Adds a message to the user's inbox unless they switched that type off or it was already sent
   * (same dedupeKey). Returns the new notification, or null when nothing was added.
   */
  async notify(user: User, input: NotifyInput): Promise<Notification | null> {
    const settings = await this.userPreferencesService.getNotificationSettingsForUser(user);

    if (!settings[input.type]) {
      return null;
    }

    const result = await this.notificationsRepository
      .createQueryBuilder()
      .insert()
      .into(Notification)
      .values({
        userId: user.id,
        type: input.type,
        title: input.title,
        body: input.body,
        route: input.route ?? null,
        dedupeKey: input.dedupeKey,
      })
      .orIgnore()
      .returning('*')
      .execute();

    const created = (result.raw as Notification[])[0];
    return created ?? null;
  }

  async findForUser(user: User, page: number, limit: number): Promise<NotificationListResult> {
    const [data, total] = await this.notificationsRepository.findAndCount({
      where: { userId: user.id },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit), unreadCount: await this.countUnread(user) },
    };
  }

  async countUnread(user: User): Promise<number> {
    return this.notificationsRepository.count({ where: { userId: user.id, readAt: IsNull() } });
  }

  async markReadForUser(user: User, id: string): Promise<Notification> {
    const notification = await this.notificationsRepository.findOne({ where: { id, userId: user.id } });

    if (!notification) {
      throw new NotFoundException('Notification was not found.');
    }

    if (!notification.readAt) {
      notification.readAt = new Date();
      return this.notificationsRepository.save(notification);
    }

    return notification;
  }

  async markAllReadForUser(user: User): Promise<{ updated: number }> {
    const result = await this.notificationsRepository.update(
      { userId: user.id, readAt: IsNull() },
      { readAt: new Date() },
    );

    return { updated: result.affected ?? 0 };
  }
}
