'use client';

import { useTranslations } from 'next-intl';
import { useActionState, useEffect, useRef } from 'react';

import {
  changeProjectPasswordAction,
  lockProjectAction,
  removeProjectPasswordAction,
  setProjectPasswordAction,
  type LockFormState,
} from '../lock-actions';
import { useLockMessage } from '../lock-messages';

import { PROJECT_PASSWORD_MIN_LENGTH } from '@/shared/types/project-lock';
import { Button } from '@/shared/ui/button';
import { FieldError, Input, Label } from '@/shared/ui/field';
import { SubmitButton } from '@/shared/ui/submit-button';

const EMPTY: LockFormState = {};

/**
 * Clears the password fields once a submit succeeds.
 *
 * Reset rather than left filled in: a password sitting in a form after the
 * action completed is one screenshot or shoulder away from being read, and it
 * would also be resubmitted by a refresh.
 */
function useResetOnSuccess(state: LockFormState) {
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.done) ref.current?.reset();
  }, [state]);

  return ref;
}

function Result({ state, id }: { state: LockFormState; id: string }) {
  const t = useTranslations('lock');
  const message = useLockMessage(state);

  if (message) return <FieldError id={id}>{message}</FieldError>;

  if (state.done) {
    return (
      <p role="status" className="text-xs text-success">
        {t(`done.${state.done}`)}
      </p>
    );
  }

  return null;
}

export function SetPasswordForm({ projectId }: { projectId: string }) {
  const t = useTranslations('lock');
  const [state, action] = useActionState(setProjectPasswordAction, EMPTY);
  const ref = useResetOnSuccess(state);

  return (
    <form ref={ref} action={action} className="max-w-sm space-y-3">
      <input type="hidden" name="projectId" value={projectId} />

      <div className="space-y-1.5">
        <Label htmlFor="set-password">{t('newPasswordLabel')}</Label>
        <Input
          id="set-password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={PROJECT_PASSWORD_MIN_LENGTH}
          required
        />
        <p className="text-xs text-text-muted">
          {t('passwordHint', { min: PROJECT_PASSWORD_MIN_LENGTH })}
        </p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="set-confirm">{t('confirmLabel')}</Label>
        <Input
          id="set-confirm"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
        />
      </div>

      <Result state={state} id="set-password-error" />
      <SubmitButton>{t('setSubmit')}</SubmitButton>
    </form>
  );
}

export function ChangePasswordForm({ projectId }: { projectId: string }) {
  const t = useTranslations('lock');
  const [state, action] = useActionState(changeProjectPasswordAction, EMPTY);
  const ref = useResetOnSuccess(state);

  return (
    <form ref={ref} action={action} className="max-w-sm space-y-3">
      <input type="hidden" name="projectId" value={projectId} />

      <div className="space-y-1.5">
        <Label htmlFor="change-current">{t('currentPasswordLabel')}</Label>
        <Input
          id="change-current"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="change-password">{t('newPasswordLabel')}</Label>
        <Input
          id="change-password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={PROJECT_PASSWORD_MIN_LENGTH}
          required
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="change-confirm">{t('confirmLabel')}</Label>
        <Input
          id="change-confirm"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
        />
      </div>

      <p className="text-xs text-text-muted">{t('changeHint')}</p>

      <Result state={state} id="change-password-error" />
      <SubmitButton>{t('changeSubmit')}</SubmitButton>
    </form>
  );
}

export function RemovePasswordForm({ projectId }: { projectId: string }) {
  const t = useTranslations('lock');
  const [state, action] = useActionState(removeProjectPasswordAction, EMPTY);
  const ref = useResetOnSuccess(state);

  return (
    <form ref={ref} action={action} className="max-w-sm space-y-3">
      <input type="hidden" name="projectId" value={projectId} />

      <div className="space-y-1.5">
        <Label htmlFor="remove-current">{t('currentPasswordLabel')}</Label>
        <Input
          id="remove-current"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>

      <p className="text-xs text-warning">{t('removeWarning')}</p>

      <Result state={state} id="remove-password-error" />
      <SubmitButton variant="danger">{t('removeSubmit')}</SubmitButton>
    </form>
  );
}

export function LockNowForm({ projectId }: { projectId: string }) {
  const t = useTranslations('lock');
  const [state, action] = useActionState(lockProjectAction, EMPTY);

  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="projectId" value={projectId} />
      <Result state={state} id="lock-now-error" />
      <Button type="submit" variant="secondary">
        {t('lockNowSubmit')}
      </Button>
    </form>
  );
}
