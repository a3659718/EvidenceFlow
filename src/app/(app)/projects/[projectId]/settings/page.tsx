import { AlertTriangle } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { RegisterTab } from '../tabs-provider';
import { ArchiveForm, DeleteForm } from './lifecycle-forms';

import { orNotFound } from '@/server/not-found';
import { getProjectShellView } from '@/server/services/projects';
import { Card, CardBody, CardHeader, CardTitle } from '@/shared/ui/card';

interface PageProps {
  params: Promise<{ projectId: string }>;
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('settings');
  return { title: t('title') };
}

export default async function ProjectSettingsPage({ params }: PageProps) {
  const { projectId } = await params;

  const [t, tNav] = await Promise.all([
    getTranslations('settings'),
    getTranslations('nav'),
  ]);

  const shell = await orNotFound(getProjectShellView(projectId));
  const { project } = shell;
  const isOwner = shell.role === 'owner';

  return (
    <div className="space-y-6">
      {shell.unlocked ? (
        <RegisterTab
          type="settings"
          title={tNav('settings')}
          href={`/projects/${projectId}/settings`}
        />
      ) : null}

      <h2 className="text-lg font-semibold text-text">{t('title')}</h2>

      <Card>
        <CardHeader>
          <CardTitle>{t('generalHeading')}</CardTitle>
        </CardHeader>
        <CardBody className="space-y-2 text-sm text-text-muted">
          <dl className="grid gap-2 sm:grid-cols-2">
            <div>
              <dt className="text-xs">{t('nameLabel')}</dt>
              <dd className="text-text">{project.name}</dd>
            </div>
            <div>
              <dt className="text-xs">{t('statusLabel')}</dt>
              <dd className="font-mono text-text">{project.status}</dd>
            </div>
          </dl>
          <p className="text-xs">
            <Link
              href={`/projects/${projectId}/security`}
              className="underline-offset-4 hover:underline"
            >
              {tNav('security')} →
            </Link>
          </p>
        </CardBody>
      </Card>

      {!shell.unlocked ? (
        <p className="text-sm text-text-muted">{t('errors.unlockFirst')}</p>
      ) : !isOwner ? (
        <p className="text-sm text-text-muted">{t('errors.ownerOnly')}</p>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>
                {project.status === 'archived' ? t('restoreHeading') : t('archiveHeading')}
              </CardTitle>
            </CardHeader>
            <CardBody>
              <ArchiveForm
                projectId={projectId}
                archived={project.status === 'archived'}
              />
            </CardBody>
          </Card>

          <Card className="border-error/40">
            <CardHeader className="flex items-center gap-2">
              <AlertTriangle aria-hidden className="size-4 text-error" />
              <CardTitle>{t('dangerHeading')}</CardTitle>
            </CardHeader>
            <CardBody>
              <DeleteForm projectId={projectId} projectName={project.name} />
            </CardBody>
          </Card>
        </>
      )}
    </div>
  );
}
