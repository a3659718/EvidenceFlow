import { Lock, LockOpen } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { ProjectSidebar, ShellContent, type SidebarSection } from './project-sidebar';
import { TabShortcuts, TabStrip } from './tab-strip';
import { TabsProvider } from './tabs-provider';

import { orNotFound } from '@/server/not-found';
import { getProjectShellView } from '@/server/services/projects';
import { getTabState } from '@/server/services/workspace-tabs';
import { Badge } from '@/shared/ui/badge';

interface LayoutProps {
  children: React.ReactNode;
  params: Promise<{ projectId: string }>;
}

/**
 * The project workspace shell.
 *
 * Wraps every route under a project with its sidebar and tab strip. The tabs
 * are navigation state, not a second rendering system: each one holds the
 * route it opens, so a tab can only ever show a page that exists
 * (docs/ARCHITECTURE.md §7).
 */
export default async function ProjectLayout({ children, params }: LayoutProps) {
  const { projectId } = await params;

  const [t, tNav, tTabs] = await Promise.all([
    getTranslations('projects'),
    getTranslations('nav'),
    getTranslations('tabs'),
  ]);

  const [shell, tabState] = await Promise.all([
    orNotFound(getProjectShellView(projectId)),
    orNotFound(getTabState(projectId)),
  ]);

  const { project } = shell;
  const base = `/projects/${projectId}`;

  const sections: SidebarSection[] = [
    { key: 'overview', label: tNav('overview'), href: base, count: null },
    {
      key: 'cases',
      label: tNav('cases'),
      href: `${base}/cases`,
      count: project.caseCount,
    },
    {
      key: 'evidence',
      label: tNav('evidence'),
      href: `${base}/evidence`,
      count: project.evidenceCount,
    },
    { key: 'security', label: tNav('security'), href: `${base}/security`, count: null },
    { key: 'settings', label: tNav('settings'), href: `${base}/settings`, count: null },
    // Shown so the shape of the product is visible, but not as links that go
    // nowhere: these arrive with their features.
    { key: 'chat', label: tNav('aiChat'), href: base, count: null, milestone: 'M10' },
    { key: 'timeline', label: tNav('timeline'), href: base, count: null, milestone: 'M13' },
    { key: 'graph', label: tNav('graph'), href: base, count: null, milestone: 'M14' },
    { key: 'reports', label: tNav('reports'), href: base, count: null, milestone: 'M15' },
  ];

  // Only the routes that exist can be opened as a new tab.
  const openable = sections
    .filter((section) => !section.milestone)
    .map((section) => ({ label: section.label, href: section.href }));

  return (
    <TabsProvider projectId={projectId} initial={tabState}>
      <div className="flex min-h-[70vh] overflow-hidden rounded-[var(--radius-lg)] border border-border bg-bg">
        <ProjectSidebar sections={sections} locked={!shell.unlocked} />

        <ShellContent>
          <div className="flex items-center gap-3 border-b border-border bg-surface px-4 py-2">
            <Link
              href="/projects"
              className="shrink-0 text-xs text-text-muted underline-offset-4 hover:underline"
            >
              ← {t('title')}
            </Link>
            {/*
              The project name is the heading for every page in the shell, so
              it is the h1 and each section's own title is an h2 beneath it.
            */}
            <h1 className="truncate text-sm font-semibold text-text">{project.name}</h1>
            {project.isLocked ? (
              <Badge tone={shell.unlocked ? 'info' : 'warning'}>
                {shell.unlocked ? (
                  <LockOpen aria-hidden />
                ) : (
                  <Lock aria-hidden />
                )}
                {shell.unlocked ? tTabs('unlocked') : t('locked')}
              </Badge>
            ) : null}
          </div>

          <TabStrip sections={openable} />
          <TabShortcuts />

          <div className="px-4 py-6">{children}</div>
        </ShellContent>
      </div>
    </TabsProvider>
  );
}
