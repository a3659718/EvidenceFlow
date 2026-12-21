'use client';

import { useTranslations } from 'next-intl';
import { useActionState } from 'react';

import { unlockProjectAction, type LockFormState } from './lock-actions';
import { useLockMessage } from './lock-messages';

import { FieldError, Input, Label } from '@/shared/ui/field';
import { SubmitButton } from '@/shared/ui/submit-button';

const EMPTY: LockFormState = {};

export function UnlockForm({ projectId }: { projectId: string }) {
  const t = useTranslations('lock');
  const [state, action] = useActionState(unlockProjectAction, EMPTY);
  const message = useLockMessage(state);

  return (
    <form action={action} className="max-w-sm space-y-3">
      <input type="hidden" name="projectId" value={projectId} />

      <div className="space-y-1.5">
        <Label htmlFor="unlock-password">{t('passwordLabel')}</Label>
        <Input
          id="unlock-password"
          name="password"
          type="password"
          // The browser's saved-password manager is the right place for this,
          // and `current-password` is what tells it which field it is.
          autoComplete="current-password"
          required
          autoFocus
          aria-describedby={message ? 'unlock-error' : undefined}
        />
      </div>

      {message ? <FieldError id="unlock-error">{message}</FieldError> : null}

      <SubmitButton>{t('unlockSubmit')}</SubmitButton>
    </form>
  );
}
