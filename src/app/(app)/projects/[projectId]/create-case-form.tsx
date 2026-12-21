'use client';

import { useTranslations } from 'next-intl';
import { useActionState, useEffect, useRef } from 'react';

import { createCaseAction, type FormState } from '../actions';

import { CASE_PRIORITIES } from '@/shared/types/case';
import { FieldError, Input, Label, Select, Textarea } from '@/shared/ui/field';
import { SubmitButton } from '@/shared/ui/submit-button';

const EMPTY: FormState = {};

export function CreateCaseForm({ projectId }: { projectId: string }) {
  const t = useTranslations('cases');
  const tv = useTranslations('validation');
  const te = useTranslations('errors');
  const tp = useTranslations('priority');

  const [state, action] = useActionState(createCaseAction, EMPTY);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    // See create-project-form.tsx: keyed on `ok` so the form does not clear
    // itself on mount, before anything has been submitted.
    if (state.ok) formRef.current?.reset();
  }, [state]);

  const message = state.errorKey
    ? ['required', 'tooLong'].includes(state.errorKey)
      ? tv(state.errorKey as 'required' | 'tooLong')
      : tv('failed')
    : state.error
      ? te('generic')
      : null;

  return (
    <form ref={formRef} action={action} className="space-y-4">
      <input type="hidden" name="projectId" value={projectId} />

      <div className="space-y-1.5">
        <Label htmlFor="case-name">{t('nameLabel')}</Label>
        <Input id="case-name" name="name" required maxLength={200} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="case-number">{t('numberLabel')}</Label>
          <Input id="case-number" name="caseNumber" maxLength={120} />
          <p className="text-xs text-text-muted">{t('numberHint')}</p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="case-priority">{t('priorityLabel')}</Label>
          <Select id="case-priority" name="priority" defaultValue="normal">
            {CASE_PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {tp(priority)}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {/*
          Free text, not a dropdown of one country's case types: the product
          must not assume a single legal system (docs/PRD.md §2).
        */}
        <div className="space-y-1.5">
          <Label htmlFor="case-type">{t('typeLabel')}</Label>
          <Input
            id="case-type"
            name="caseType"
            maxLength={60}
            placeholder={t('typePlaceholder')}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="case-jurisdiction">{t('jurisdictionLabel')}</Label>
          <Input
            id="case-jurisdiction"
            name="jurisdiction"
            maxLength={120}
            placeholder={t('jurisdictionPlaceholder')}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="case-description">{t('descriptionLabel')}</Label>
        <Textarea id="case-description" name="description" maxLength={4000} />
      </div>

      {message ? <FieldError id="create-case-error">{message}</FieldError> : null}

      <SubmitButton>{t('submit')}</SubmitButton>
    </form>
  );
}
