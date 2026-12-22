'use client';

import { Building2, Check, ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useTransition } from 'react';

import { selectWorkspaceAction } from './workspace-actions';

import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

export interface WorkspaceOption {
  id: string;
  name: string;
  projectCount: number;
}

/**
 * Picks the workspace in scope.
 *
 * A single workspace renders as plain text rather than a one-item menu: most
 * people will only ever have their personal workspace, and a control that
 * cannot change anything is noise.
 */
export function WorkspaceSwitcher({
  workspaces,
  currentId,
}: {
  workspaces: WorkspaceOption[];
  currentId: string | null;
}) {
  const t = useTranslations('workspace');
  const [pending, startTransition] = useTransition();

  const current = workspaces.find((workspace) => workspace.id === currentId) ?? null;

  if (workspaces.length === 0) return null;

  if (workspaces.length === 1) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-text-muted">
        <Building2 aria-hidden className="size-3.5" />
        {current?.name}
      </span>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" disabled={pending} aria-label={t('switch')}>
          <Building2 aria-hidden />
          <span className="max-w-32 truncate">{current?.name ?? t('none')}</span>
          <ChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>{t('switch')}</DropdownMenuLabel>
        {workspaces.map((workspace) => (
          <DropdownMenuItem
            key={workspace.id}
            onSelect={() =>
              startTransition(async () => {
                await selectWorkspaceAction(workspace.id);
              })
            }
          >
            <span className="flex-1 truncate">{workspace.name}</span>
            <span className="font-mono text-xs text-text-muted">
              {workspace.projectCount}
            </span>
            {workspace.id === currentId ? (
              <Check aria-hidden className="size-3.5 text-primary" />
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
