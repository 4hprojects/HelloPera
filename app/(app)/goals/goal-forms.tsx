'use client';

import { useActionState, useState } from 'react';
import {
  allocateToGoalAction,
  archiveGoalAction,
  createGoalAction,
} from '@/app/actions/goals';
import type { ActionState } from '@/app/actions/auth';
import { FormAlert } from '@/components/auth/form-alert';
import { FormField } from '@/components/auth/form-field';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/field';

const initial: ActionState = {};

/** A fresh request id after every success: a double submit replays, never doubles. */
function useRequestAction(
  fn: (prev: ActionState, formData: FormData) => Promise<ActionState>,
) {
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [state, action, pending] = useActionState(
    async (prev: ActionState, formData: FormData) => {
      const result = await fn(prev, formData);
      if (result.success) setRequestId(crypto.randomUUID());
      return result;
    },
    initial,
  );
  return { requestId, state, action, pending };
}

export function CreateGoalForm({
  accounts,
  today,
}: {
  accounts: Array<{ id: string; name: string; currency: string }>;
  today: string;
}) {
  const { requestId, state, action, pending } = useRequestAction(createGoalAction);
  return (
    <form action={action} noValidate>
      <input type="hidden" name="requestId" value={requestId} />
      {state.error ? <FormAlert tone="error">{state.error}</FormAlert> : null}
      {state.success ? <FormAlert tone="success">{state.success}</FormAlert> : null}
      <FormField
        id="goal-name"
        name="name"
        label="Goal"
        placeholder="Emergency fund"
        required
        error={state.fieldErrors?.name}
      />
      <FormField
        id="goal-target"
        name="target"
        label="Target amount"
        inputMode="decimal"
        autoComplete="off"
        required
        error={state.fieldErrors?.target}
      />
      <SelectField
        id="goal-account"
        name="accountId"
        label="Kept in"
        defaultValue={accounts[0]?.id ?? ''}
        wrapClassName="mb-4"
        error={state.fieldErrors?.accountId}
      >
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} ({a.currency})
          </option>
        ))}
      </SelectField>
      <FormField
        id="goal-date"
        name="targetDate"
        label="Target date (optional)"
        type="date"
        min={today}
        error={state.fieldErrors?.targetDate}
      />
      <Button
        type="submit"
        disabled={pending || accounts.length === 0}
        className="w-full"
      >
        {pending ? 'Creating…' : 'Create goal'}
      </Button>
    </form>
  );
}

export function AllocateForm({ goalId, goalName }: { goalId: string; goalName: string }) {
  const { requestId, state, action, pending } = useRequestAction(allocateToGoalAction);
  const id = goalId.slice(0, 8);
  return (
    <form
      action={action}
      noValidate
      className="mt-3"
      aria-label={`Set aside or release for ${goalName}`}
    >
      <input type="hidden" name="requestId" value={requestId} />
      <input type="hidden" name="goalId" value={goalId} />
      {state.error ? <FormAlert tone="error">{state.error}</FormAlert> : null}
      {state.success ? <FormAlert tone="success">{state.success}</FormAlert> : null}
      <FormField
        id={`amount-${id}`}
        name="amount"
        label="Amount"
        inputMode="decimal"
        autoComplete="off"
        wrapClassName="mb-2"
        error={state.fieldErrors?.amount}
      />
      <div className="grid grid-cols-2 gap-2">
        <Button type="submit" name="direction" value="add" disabled={pending} size="sm">
          Set aside
        </Button>
        <Button
          type="submit"
          name="direction"
          value="withdraw"
          disabled={pending}
          size="sm"
          variant="ghost"
        >
          Release
        </Button>
      </div>
    </form>
  );
}

export function ArchiveGoalButton({ goalId }: { goalId: string }) {
  const [state, action, pending] = useActionState(archiveGoalAction, initial);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (
          !confirm(
            'Close this goal? Its money stays in the account and becomes free again.',
          )
        )
          e.preventDefault();
      }}
    >
      <input type="hidden" name="goalId" value={goalId} />
      {state.error ? <FormAlert tone="error">{state.error}</FormAlert> : null}
      <Button type="submit" disabled={pending} size="sm" variant="ghost">
        Close goal
      </Button>
    </form>
  );
}
