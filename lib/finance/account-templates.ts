import { DEFAULT_NATURE, type AccountNature, type AccountType } from './types';

/**
 * HP-052: starting points for the accounts most people in the Philippines
 * keep. A template only fills the form, and every field stays editable.
 * Nothing here is an integration or a partnership: HelloPera never connects
 * to these providers, and the names are the plain words people use for them.
 * The form always offers "Custom", and every account type stays available.
 */
export type AccountTemplate = {
  id: string;
  label: string;
  /** One line under the label: what the account is for. */
  description: string;
  type: AccountType;
  /** Set only for `other`, which has no default nature. */
  nature?: AccountNature;
  name: string;
  institution?: string;
  /** Shown under the form when the template is chosen. */
  note?: string;
};

export const ACCOUNT_TEMPLATES: readonly AccountTemplate[] = [
  {
    id: 'cash',
    label: 'Cash wallet',
    description: 'Bills and coins you carry',
    type: 'cash',
    name: 'Wallet',
  },
  {
    id: 'gcash',
    label: 'GCash',
    description: 'E-wallet balance',
    type: 'gcash',
    name: 'GCash',
  },
  {
    id: 'maya',
    label: 'Maya',
    description: 'E-wallet or savings balance',
    type: 'maya',
    name: 'Maya',
  },
  {
    id: 'bank',
    label: 'Bank account',
    description: 'Savings or checking',
    type: 'bank',
    name: '',
  },
  {
    id: 'credit_card',
    label: 'Credit card',
    description: 'What you owe on the card',
    type: 'credit_card',
    name: 'Credit card',
  },
  {
    id: 'bnpl',
    label: 'Buy now, pay later',
    description: 'Installment app or store plan',
    type: 'other',
    nature: 'liability',
    name: 'Buy now, pay later',
    note: 'Enter what you still owe. Record each installment you pay as a transfer to this account.',
  },
  {
    id: 'gov_savings',
    label: 'Pag-IBIG MP2 or SSS savings',
    description: 'Voluntary savings you can claim back',
    type: 'investment',
    name: 'Pag-IBIG MP2',
    institution: 'Pag-IBIG Fund',
    note: 'Use this for savings you own. Mandatory SSS, PhilHealth and Pag-IBIG deductions are expenses, not accounts.',
  },
  {
    id: 'gov_loan',
    label: 'SSS or Pag-IBIG loan',
    description: 'Salary, calamity or housing loan',
    type: 'loan',
    name: 'SSS salary loan',
    institution: 'SSS',
  },
  {
    id: 'utang',
    label: 'Utang to someone',
    description: 'Money you borrowed from a person',
    type: 'other',
    nature: 'liability',
    name: 'Utang',
    note: 'Money someone owes you belongs in Receivables instead.',
  },
  {
    id: 'freelance',
    label: 'Freelance payouts',
    description: 'Where client payments land',
    type: 'paypal',
    name: 'Freelance payouts',
    note: 'Record each client payment as income to this account.',
  },
];

/** The nature a template creates: explicit for `other`, the type default otherwise. */
export function templateNature(t: AccountTemplate): AccountNature {
  if (t.type === 'other') {
    if (!t.nature) throw new Error(`template ${t.id} needs a nature`);
    return t.nature;
  }
  return DEFAULT_NATURE[t.type];
}

export function findTemplate(id: string | null | undefined): AccountTemplate | null {
  return ACCOUNT_TEMPLATES.find((t) => t.id === id) ?? null;
}
