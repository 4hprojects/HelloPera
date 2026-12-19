import { describe, expect, it } from 'vitest';
import { ClaudeAIProvider } from '@/lib/ai/claude-provider';
import { AI_TIMEOUT_MS } from '@/lib/ai/model';
import {
  ClaudeExtractionProvider,
  OCR_MAX_RETRIES,
  OCR_TIMEOUT_MS,
} from './claude-provider';

/** HP-056: no provider call may hang a request or a job for the SDK default. */
describe('provider timeouts', () => {
  const clientOf = (p: object) =>
    (p as unknown as { client: { timeout: number; maxRetries: number } }).client;

  it('bounds document reads whether or not a key is passed', () => {
    for (const p of [
      new ClaudeExtractionProvider('sk-test-not-real'),
      new ClaudeExtractionProvider(),
    ]) {
      expect(clientOf(p).timeout).toBe(OCR_TIMEOUT_MS);
      expect(clientOf(p).maxRetries).toBe(OCR_MAX_RETRIES);
    }
    expect(OCR_TIMEOUT_MS).toBeLessThanOrEqual(120_000);
  });

  it('bounds assistant calls whether or not a key is passed', () => {
    for (const p of [new ClaudeAIProvider('sk-test-not-real'), new ClaudeAIProvider()]) {
      expect(clientOf(p).timeout).toBe(AI_TIMEOUT_MS);
    }
  });
});

describe('truncated document reads (HP-056)', () => {
  it('refuses output cut off at max_tokens instead of keeping a partial draft', async () => {
    const p = new ClaudeExtractionProvider('sk-test-not-real');
    (p as unknown as { client: unknown }).client = {
      messages: {
        create: async () => ({
          stop_reason: 'max_tokens',
          model: 'test',
          usage: { input_tokens: 1, output_tokens: 8192 },
          content: [
            {
              type: 'tool_use',
              name: 'record_extraction',
              id: 't',
              input: { merchant: 'Half' },
            },
          ],
        }),
      },
    };
    await expect(
      p.extract({
        bytes: new Uint8Array([1, 2, 3]),
        mimeType: 'image/png',
        defaultCurrency: 'PHP',
        timezone: 'Asia/Manila',
      }),
    ).rejects.toMatchObject({ code: 'TRUNCATED' });
  });
});
