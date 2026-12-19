'use client';

import { useActionState } from 'react';
import { voidTransactionAction } from '@/app/actions/finance';
import { Button } from '@/components/ui/button';
import { FormAlert } from '@/components/auth/form-alert';

/**
 * HP-047: undo right after saving. It is the ordinary audited void, with a
 * stated reason, so the entry stays in history as voided rather than
 * disappearing.
 */
export function UndoCreated({ id }: { id: string }) {
  const [state, action, pending] = useActionState(voidTransactionAction, {});
  if (state.success)
    return (
      <FormAlert tone="success">
        Undone. The entry is voided and your balances are back.
      </FormAlert>
    );
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="reason" value="Undone right after entry" />
      {state.error ? <FormAlert tone="error">{state.error}</FormAlert> : null}
      <Button type="submit" variant="ghost" size="sm" disabled={pending}>
        {pending ? 'Undoing…' : 'Undo'}
      </Button>
    </form>
  );
}
