'use client';

import { useActionState, useState } from 'react';
import {
  reconcileAccountAction,
  voidReconciliationAction,
} from '@/app/actions/reconciliation';
import type { ActionState } from '@/app/actions/auth';
import { FormAlert } from '@/components/auth/form-alert';
import { FormField } from '@/components/auth/form-field';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';

const initial: ActionState = {};

export function ReconcileForm({
  accountId,
  today,
}: {
  accountId: string;
  today: string;
}) {
  // A fresh request id per attempt: a double submit replays, it never posts twice.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [state, action, pending] = useActionState(
    async (prev: ActionState, formData: FormData) => {
      const result = await reconcileAccountAction(prev, formData);
      if (result.success) setRequestId(crypto.randomUUID());
      return result;
    },
    initial,
  );
  const [adjust, setAdjust] = useState(false);

  return (
    <form action={action} noValidate>
      <input type="hidden" name="requestId" value={requestId} />
      <input type="hidden" name="accountId" value={accountId} />
      {state.error ? <FormAlert tone="error">{state.error}</FormAlert> : null}
      {state.success ? <FormAlert tone="success">{state.success}</FormAlert> : null}

      <FormField
        id="statementDate"
        name="statementDate"
        label="Statement date"
        type="date"
        max={today}
        defaultValue={today}
        required
        error={state.fieldErrors?.statementDate}
      />
      <FormField
        id="statementBalance"
        name="statementBalance"
        label="Statement balance"
        inputMode="decimal"
        autoComplete="off"
        placeholder="12450.00"
        required
        hint="For example 12,450.00. Use a minus sign for an overdrawn balance."
        error={state.fieldErrors?.statementBalance}
      />

      <div className="mb-4 flex items-start gap-3">
        <input
          id="adjust"
          name="adjust"
          type="checkbox"
          checked={adjust}
          onChange={(e) => setAdjust(e.target.checked)}
          aria-describedby="adjust-hint"
          className="mt-1 h-5 w-5 shrink-0 accent-[var(--hp-primary)]"
        />
        <div>
          <Label htmlFor="adjust">Adjust HelloPera to match if they differ</Label>
          <p id="adjust-hint" className="hp-small text-text-muted">
            Adds one adjustment entry for the difference, never income or spending. Leave
            this off to record the difference and look for missing entries first.
          </p>
        </div>
      </div>

      {adjust ? (
        <FormField
          id="note"
          name="note"
          label="Why do they differ?"
          maxLength={500}
          required
          hint="For example: bank fee not recorded, or interest credited."
          error={state.fieldErrors?.note}
        />
      ) : null}

      <Button type="submit" disabled={pending}>
        {pending ? 'Checking…' : 'Compare with statement'}
      </Button>
    </form>
  );
}

export function UndoReconciliation({
  id,
  accountId,
  adjusted,
}: {
  id: string;
  accountId: string;
  adjusted: boolean;
}) {
  const [state, action, pending] = useActionState(voidReconciliationAction, initial);
  const [open, setOpen] = useState(false);
  if (state.success)
    return <p className="hp-small mt-2 text-text-muted">{state.success}</p>;
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="hp-small mt-2 inline-flex min-h-11 items-center font-medium text-primary-text"
      >
        Undo
      </button>
    );
  }
  return (
    <form action={action} className="mt-3" noValidate>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="accountId" value={accountId} />
      {state.error ? <FormAlert tone="error">{state.error}</FormAlert> : null}
      <FormField
        id={`reason-${id}`}
        name="reason"
        label="Reason for undoing"
        maxLength={500}
        required
        hint={adjusted ? 'Its adjustment entry will be voided.' : undefined}
        error={state.fieldErrors?.reason}
      />
      <div className="flex gap-2">
        <Button type="submit" variant="secondary" size="sm" disabled={pending}>
          {pending ? 'Undoing…' : 'Undo reconciliation'}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
