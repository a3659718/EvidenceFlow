import { Lock, LockOpen, ShieldAlert } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { RegisterTab } from '../tabs-provider';
import {
  ChangePasswordForm,
  LockNowForm,
  RemovePasswordForm,
  SetPasswordForm,
} from './lock-forms';

import { orNotFound } from '@/server/not-found';
import { getProjectLockState } from '@/server/services/project-lock';
import { Badge } from '@/shared/ui/badge';
import { Card, CardBody, CardHeader, CardTitle } from '@/shared/ui/card';

interface PageProps {
  params: Promise<{ projectId: string }>;
}

export const metadata: Metadata = { title: 'Project security' };

/**
 * Project security settings.
 *
 * The page shows the state of the lock and, for an owner, the three actions
 * that change it. Everything it displays comes from getProjectLockState, which
 * runs the membership guard — a non-member gets a 404 here exactly as they do
 * on the project page.
 */
export default async function ProjectSecurityPage({ params }: PageProps) {
  const { projectId } = await params;

  const [t, tProjects, tNav] = await Promise.all([
    getTranslations('lock'),
    getTranslations('projects'),
    getTranslations('nav'),
  ]);

  const state = await orNotFound(getProjectLockState(projectId));

  return (
    <div className="space-y-6">
      {/*
        Registered only when unlocked: a tab is persisted, and while the
        project is locked nothing about it should be written down.
      */}
      {state.unlocked ? (
        <RegisterTab
          type="security"
          title={tNav('security')}
          href={`/projects/${projectId}/security`}
        />
      ) : null}

      <header className="space-y-1">
        <Link
          href={`/projects/${projectId}`}
          className="text-xs text-text-muted underline-offset-4 hover:underline"
        >
          ← {tProjects('backToProject')}
        </Link>
        <h2 className="text-xl font-semibold text-text">{t('settingsTitle')}</h2>
        <p className="max-w-2xl text-sm text-text-muted">{t('settingsIntro')}</p>
      </header>

      <Card>
        <CardHeader className="flex items-center gap-2">
          {state.isLocked ? (
            <Lock aria-hidden className="size-4 text-warning" />
          ) : (
            <LockOpen aria-hidden className="size-4 text-text-muted" />
          )}
          <CardTitle>{t('statusHeading')}</CardTitle>
          <Badge tone={state.isLocked ? 'warning' : 'neutral'}>
            {state.isLocked ? t('statusLocked') : t('statusUnlocked')}
          </Badge>
        </CardHeader>
        <CardBody className="space-y-3 text-sm text-text-muted">
          <p>{state.isLocked ? t('statusLockedBody') : t('statusUnlockedBody')}</p>

          {state.isLocked ? (
            <dl className="grid gap-2 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-text-muted">{t('idleLockLabel')}</dt>
                <dd className="font-mono text-text">
                  {t('minutes', { count: state.idleLockMinutes })}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-muted">{t('ttlLabel')}</dt>
                <dd className="font-mono text-text">
                  {t('minutes', { count: state.unlockTtlMinutes })}
                </dd>
              </div>
              {state.expiresAt ? (
                <div>
                  <dt className="text-xs text-text-muted">{t('expiresLabel')}</dt>
                  <dd className="font-mono text-text">{state.expiresAt}</dd>
                </div>
              ) : null}
              {state.idleDeadline ? (
                <div>
                  <dt className="text-xs text-text-muted">{t('idleDeadlineLabel')}</dt>
                  <dd className="font-mono text-text">{state.idleDeadline}</dd>
                </div>
              ) : null}
            </dl>
          ) : null}

          {/*
            The lock is a barrier to someone at the keyboard, not encryption.
            Saying so here keeps the page from implying a protection the
            product does not provide (docs/SECURITY.md §3.2).
          */}
          <p className="flex items-start gap-2 rounded-[var(--radius-sm)] bg-surface-2 p-3 text-xs">
            <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-text-muted" />
            <span>{t('notEncryptionNotice')}</span>
          </p>
        </CardBody>
      </Card>

      {state.isLocked && state.unlocked ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('lockNowHeading')}</CardTitle>
          </CardHeader>
          <CardBody className="space-y-3">
            <p className="text-sm text-text-muted">{t('lockNowBody')}</p>
            <LockNowForm projectId={projectId} />
          </CardBody>
        </Card>
      ) : null}

      {state.canManage ? (
        <>
          {!state.isLocked ? (
            <Card>
              <CardHeader>
                <CardTitle>{t('setHeading')}</CardTitle>
              </CardHeader>
              <CardBody className="space-y-3">
                <p className="text-sm text-text-muted">{t('setBody')}</p>
                <SetPasswordForm projectId={projectId} />
              </CardBody>
            </Card>
          ) : null}

          {state.isLocked && state.unlocked ? (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>{t('changeHeading')}</CardTitle>
                </CardHeader>
                <CardBody>
                  <ChangePasswordForm projectId={projectId} />
                </CardBody>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>{t('removeHeading')}</CardTitle>
                </CardHeader>
                <CardBody>
                  <RemovePasswordForm projectId={projectId} />
                </CardBody>
              </Card>
            </>
          ) : null}

          {state.isLocked && !state.unlocked ? (
            <p className="text-sm text-text-muted">{t('unlockFirst')}</p>
          ) : null}
        </>
      ) : (
        <p className="text-sm text-text-muted">{t('ownerOnlyNotice')}</p>
      )}
    </div>
  );
}
