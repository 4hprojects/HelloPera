import { describe, expect, it } from 'vitest';
import { createAccountSchema } from '@/schemas/finance.schema';
import { ACCOUNT_TEMPLATES, findTemplate, templateNature } from './account-templates';
import { ACCOUNT_TYPES } from './types';

describe('account templates (HP-052)', () => {
  it('have unique ids and use only existing account types', () => {
    const ids = ACCOUNT_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain('custom');
    for (const t of ACCOUNT_TEMPLATES) expect(ACCOUNT_TYPES).toContain(t.type);
  });

  it('give `other` an explicit nature and leave typed templates on their default', () => {
    for (const t of ACCOUNT_TEMPLATES) {
      if (t.type === 'other') expect(t.nature).toBeDefined();
      else expect(t.nature).toBeUndefined();
      expect(['asset', 'liability']).toContain(templateNature(t));
    }
    expect(templateNature(findTemplate('bnpl')!)).toBe('liability');
    expect(templateNature(findTemplate('utang')!)).toBe('liability');
    expect(templateNature(findTemplate('gov_savings')!)).toBe('asset');
  });

  it('cover the Philippine set the roadmap names', () => {
    for (const id of [
      'cash',
      'gcash',
      'maya',
      'bank',
      'credit_card',
      'bnpl',
      'gov_savings',
      'gov_loan',
      'utang',
      'freelance',
    ])
      expect(findTemplate(id), id).not.toBeNull();
    expect(findTemplate('custom')).toBeNull();
  });

  it('make no partnership or integration claims', () => {
    const text = JSON.stringify(ACCOUNT_TEMPLATES).toLowerCase();
    for (const word of [
      'partner',
      'official',
      'connect',
      'sync',
      'link your',
      'integrat',
    ])
      expect(text).not.toContain(word);
  });

  it('produce a form the account schema accepts', () => {
    for (const t of ACCOUNT_TEMPLATES) {
      if (t.type === 'loan' || t.type === 'bank') continue; // need fields only the person knows
      const parsed = createAccountSchema.safeParse({
        requestId: crypto.randomUUID(),
        type: t.type,
        nature: templateNature(t),
        name: t.name,
        institutionName: t.institution ?? '',
        currencyCode: 'PHP',
        openingBalance: '0',
      });
      expect(parsed.success, `${t.id}: ${JSON.stringify(parsed.error?.issues)}`).toBe(
        true,
      );
    }
  });
});
