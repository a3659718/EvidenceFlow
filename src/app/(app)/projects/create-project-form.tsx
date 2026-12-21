'use client';

import { useTranslations } from 'next-intl';
import { useActionState, useEffect, useRef } from 'react';

import { createProjectAction, type FormState } from './actions';

import { FieldError, Input, Label, Textarea } from '@/shared/ui/field';
import { SubmitButton } from '@/shared/ui/submit-button';

interface Workspace {
  id: string;
  name: string;
}

const EMPTY: FormState = {};

export function CreateProjectForm({ workspaces }: { workspaces: Workspace[] }) {
  const t = useTranslations('projects');
  const tv = useTranslations('validation');
  const te = useTranslations('errors');

  const [state, action] = useActionState(createProjectAction, EMPTY);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    // Clear the fields once a submit came back clean, so the next project does
    // not start from the previous one's values. Keyed on `ok`, which is absent
    // until an action has actually run: resetting on "no error" would fire on
    // mount and discard whatever was typed before hydration.
    if (state.ok) formRef.current?.reset();
  }, [state]);

  const message = state.errorKey
    ? // Keys come from the zod schema; anything unexpected falls back.
      ['required', 'tooLong'].includes(state.errorKey)
      ? tv(state.errorKey as 'required' | 'tooLong')
      : tv('failed')
    : state.error
      ? te('generic')
      : null;

  if (workspaces.length === 0) return null;

  return (
    <form ref={formRef} action={action} className="space-y-4">
      {workspaces.length === 1 ? (
        <input type="hidden" name="workspaceId" value={workspaces[0]!.id} />
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor="workspaceId">{t('workspaceLabel')}</Label>
          <select
            id="workspaceId"
            name="workspaceId"
            className="w-full rounded-[var(--radius-sm)] border border-border-strong bg-bg px-3 py-2 text-sm text-text"
          >
            {workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="name">{t('nameLabel')}</Label>
        <Input
          id="name"
          name="name"
          required
          maxLength={120}
          placeholder={t('namePlaceholder')}
          aria-describedby={message ? 'create-project-error' : undefined}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="category">{t('categoryLabel')}</Label>
        <Input
          id="category"
          name="category"
          maxLength={60}
          placeholder={t('categoryPlaceholder')}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="description">{t('descriptionLabel')}</Label>
        <Textarea id="description" name="description" maxLength={2000} />
      </div>

      {message ? <FieldError id="create-project-error">{message}</FieldError> : null}

      <SubmitButton>{t('submit')}</SubmitButton>
    </form>
  );
}
