import Anthropic from '@anthropic-ai/sdk';
import { ConfigService } from '@nestjs/config';

export const ANTHROPIC_CLIENT = 'ANTHROPIC_CLIENT';

export const anthropicClientProvider = {
  provide: ANTHROPIC_CLIENT,
  useFactory: (configService: ConfigService) =>
    new Anthropic({ apiKey: configService.get<string>('anthropic.apiKey') }),
  inject: [ConfigService],
};
