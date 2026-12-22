'use client';

import { useTranslations } from 'next-intl';
import { useActionState } from 'react';

import {
  archiveProjectAction,
  deleteProjectAction,
  restoreProjectAction,
  type LifecycleFormState,
} from './lifecycle-actions';

import { FieldError, Input, Label } from '@/shared/ui/field';
import { SubmitButton } from '@/shared/ui/submit-button';

const EMPTY: LifecycleFormState = {};

function useMessage(state: LifecycleFormState): string | null {
  const t = useTranslations('settings');

  if (state.errorKey === 'confirmationMismatch') return t('errors.confirmationMismatch');
  if (state.errorKey) return t('errors.generic');
  if (state.error === 'PROJECT_LOCKED') return t('errors.unlockFirst');
  if (state.error === 'FORBIDDEN') return t('errors.ownerOnly');
  if (state.error) return t('errors.generic');

  return null;
}

export function ArchiveForm({
  projectId,
  archived,
}: {
  projectId: string;
  archived: boolean;
}) {
  const t = useTranslations('settings');
  const [state, action] = useActionState(
    archived ? restoreProjectAction : archiveProjectAction,
    EMPTY,
  );
  const message = useMessage(state);

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="projectId" value={projectId} />
      <p className="text-sm text-text-muted">
        {archived ? t('restoreBody') : t('archiveBody')}
      </p>
      {message ? <FieldError id="archive-error">{message}</FieldError> : null}
      {state.done ? (
        <p role="status" className="text-xs text-success">
          {t(`done.${state.done}`)}
        </p>
      ) : null}
      <SubmitButton variant={archived ? 'primary' : 'secondary'}>
        {archived ? t('restoreSubmit') : t('archiveSubmit')}
      </SubmitButton>
    </form>
  );
}

/**
 * Deleting asks for the project's name.
 *
 * Typing the name is the only confirmation in the product so far that cannot
 * be dismissed by habit, and the server checks it too — a dialog the client
 * could skip would not be a confirmation at all.
 */
export function DeleteForm({
  projectId,
  projectName,
}: {
  projectId: string;
  projectName: string;
}) {
  const t = useTranslations('settings');
  const [state, action] = useActionState(deleteProjectAction, EMPTY);
  const message = useMessage(state);

  return (
    <form action={action} className="max-w-sm space-y-3">
      <input type="hidden" name="projectId" value={projectId} />

      <p className="text-sm text-text-muted">{t('deleteBody', { days: 30 })}</p>

      <div className="space-y-1.5">
        <Label htmlFor="delete-confirmation">
          {t('deleteConfirmLabel', { name: projectName })}
        </Label>
        <Input
          id="delete-confirmation"
          name="confirmation"
          required
          autoComplete="off"
          aria-describedby={message ? 'delete-error' : undefined}
        />
      </div>

      {message ? <FieldError id="delete-error">{message}</FieldError> : null}

      <SubmitButton variant="danger">{t('deleteSubmit')}</SubmitButton>
    </form>
  );
}
