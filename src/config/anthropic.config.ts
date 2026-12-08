export const DEFAULT_ANTHROPIC_MODEL = 'claude-haiku-4-5-20251001';

export default () => ({
  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY,
    model: process.env.ANTHROPIC_MODEL || DEFAULT_ANTHROPIC_MODEL,
  },
});
