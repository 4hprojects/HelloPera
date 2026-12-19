import { describe, expect, it } from 'vitest';
import { DEFAULT_PLATFORM_CEILING, isCeilingFeature, platformCeiling } from './platform';

describe('platformCeiling (HP-056)', () => {
  it('uses a configured whole number, including 0 to switch a feature off', () => {
    expect(platformCeiling('ocr_jobs', { OCR_PLATFORM_MONTHLY_LIMIT: '250' })).toBe(250);
    expect(platformCeiling('ai_queries', { AI_PLATFORM_MONTHLY_LIMIT: ' 0 ' })).toBe(0);
  });

  it('never turns a bad value into unlimited', () => {
    for (const bad of ['', '-1', '1e9', 'unlimited', '12.5', '9999999999'])
      expect(platformCeiling('ocr_jobs', { OCR_PLATFORM_MONTHLY_LIMIT: bad })).toBe(
        DEFAULT_PLATFORM_CEILING.ocr_jobs,
      );
    expect(platformCeiling('ai_queries', {})).toBe(DEFAULT_PLATFORM_CEILING.ai_queries);
  });

  it('applies only to features that call a paid provider', () => {
    expect([isCeilingFeature('ocr_jobs'), isCeilingFeature('ai_queries')]).toEqual([
      true,
      true,
    ]);
    expect([isCeilingFeature('document_uploads'), isCeilingFeature('exports')]).toEqual([
      false,
      false,
    ]);
  });
});
