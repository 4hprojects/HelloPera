'use client';

import { useActionState } from 'react';
import { setBudgetAction } from '@/app/actions/budgets';
import type { ActionState } from '@/app/actions/auth';
import { FormAlert } from '@/components/auth/form-alert';
import { FormField } from '@/components/auth/form-field';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/field';

const initial: ActionState = {};

export function BudgetForm({
  month,
  currency,
  categories,
}: {
  /** YYYY-MM */
  month: string;
  currency: string;
  categories: Array<{ id: string; name: string }>;
}) {
  const [state, action, pending] = useActionState(setBudgetAction, initial);
  return (
    <form action={action} noValidate>
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="currencyCode" value={currency} />
      {state.error ? <FormAlert tone="error">{state.error}</FormAlert> : null}
      {state.success ? <FormAlert tone="success">{state.success}</FormAlert> : null}
      <SelectField
        id="categoryId"
        name="categoryId"
        label="Category"
        defaultValue=""
        wrapClassName="mb-4"
        error={state.fieldErrors?.categoryId}
      >
        <option value="" disabled>
          Choose a category
        </option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </SelectField>
      <FormField
        id="amount"
        name="amount"
        label={`Monthly amount (${currency})`}
        inputMode="decimal"
        autoComplete="off"
        hint="Applies from this month until you change it. Leave blank to stop a budget."
        error={state.fieldErrors?.amount}
      />
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? 'Saving…' : 'Save budget'}
      </Button>
    </form>
  );
}
