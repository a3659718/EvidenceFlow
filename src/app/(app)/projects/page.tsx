import { FolderKanban, Lock } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';

import { CreateProjectForm } from './create-project-form';

import { getProjectListView } from '@/server/services/projects';
import { Badge } from '@/shared/ui/badge';
import { Card, CardBody, CardHeader, CardTitle } from '@/shared/ui/card';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('projects');
  return { title: t('title') };
}

interface PageProps {
  searchParams: Promise<{ workspace?: string; status?: string }>;
}

export default async function ProjectsPage({ searchParams }: PageProps) {
  const { workspace, status } = await searchParams;

  const [t, tStatus, tRoles] = await Promise.all([
    getTranslations('projects'),
    getTranslations('projectStatus'),
    getTranslations('roles'),
  ]);

  const view = await getProjectListView({
    workspaceId: workspace,
    status: status === 'archived' ? 'archived' : 'active',
  });
  const { workspaces, projects } = view;

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
      <section>
        <h1 className="text-xl font-semibold text-text">
          {view.showingArchived ? t('archivedTitle') : t('title')}
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-text-muted">
          {view.workspace ? t('scope', { workspace: view.workspace.name }) : t('subtitle')}
        </p>

        {/*
          Archived projects are hidden rather than deleted, so the list says how
          many are out of sight instead of quietly shortening itself.
        */}
        {view.showingArchived ? (
          <Link
            href="/projects"
            className="mt-3 inline-block text-xs text-text-muted underline-offset-4 hover:underline"
          >
            ← {t('showActive')}
          </Link>
        ) : view.archivedCount > 0 ? (
          <Link
            href="/projects?status=archived"
            className="mt-3 inline-block text-xs text-text-muted underline-offset-4 hover:underline"
          >
            {t('showArchived', { count: view.archivedCount })}
          </Link>
        ) : null}

        {projects.length === 0 ? (
          <Card className="mt-6">
            <CardBody className="flex items-center gap-3 text-sm text-text-muted">
              <FolderKanban aria-hidden className="size-5" />
              {view.showingArchived ? t('emptyArchived') : t('empty')}
            </CardBody>
          </Card>
        ) : (
          <ul className="mt-6 space-y-3">
            {projects.map((project) => (
              <li key={project.id}>
                <Card className="transition-colors hover:border-border-strong">
                  <CardBody>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/projects/${project.id}`}
                        className="text-sm font-semibold text-text underline-offset-4 hover:underline"
                      >
                        {project.name}
                      </Link>
                      <Badge tone="neutral">{tStatus(project.status)}</Badge>
                      <Badge tone="info">{tRoles(project.role)}</Badge>
                      {project.isLocked ? (
                        <Badge tone="warning">
                          <Lock aria-hidden />
                          {t('locked')}
                        </Badge>
                      ) : null}
                    </div>

                    {project.description ? (
                      <p className="mt-2 line-clamp-2 text-sm text-text-muted">
                        {project.description}
                      </p>
                    ) : null}

                    <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-text-muted">
                      {/*
                        A locked project says so instead of showing 0, which
                        would read as "this project is empty".
                      */}
                      {project.caseCount === null ? (
                        <div>{t('lockedCounts')}</div>
                      ) : (
                        <>
                          <div className="flex gap-1.5">
                            <dt>{t('caseCount')}</dt>
                            <dd className="font-mono text-text">{project.caseCount}</dd>
                          </div>
                          <div className="flex gap-1.5">
                            <dt>{t('evidenceCount')}</dt>
                            <dd className="font-mono text-text">{project.evidenceCount}</dd>
                          </div>
                        </>
                      )}
                      <div className="flex gap-1.5">
                        <dt>{t('updatedLabel')}</dt>
                        <dd className="font-mono">{project.updatedAt.slice(0, 10)}</dd>
                      </div>
                    </dl>
                  </CardBody>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      <aside>
        <Card>
          <CardHeader>
            <CardTitle>{t('newHeading')}</CardTitle>
          </CardHeader>
          <CardBody>
            <CreateProjectForm
              workspaces={workspaces.map((w) => ({ id: w.id, name: w.name }))}
            />
          </CardBody>
        </Card>
      </aside>
    </div>
  );
}
