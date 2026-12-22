import 'server-only';

import { cookies } from 'next/headers';

import { listWorkspacesForUser, type WorkspaceSummary } from '@/server/db/repositories/workspaces';
import { AppError } from '@/server/errors';
import { requireUser, requireWorkspaceMember } from '@/server/guards';
import { secureCookies } from '@/server/env';

/**
 * The workspace the user is currently looking at.
 *
 * Kept in a cookie so it survives a reload and a new tab, rather than being
 * threaded through every URL. The cookie is a *preference*, never an
 * authorization input: `resolveWorkspace` only ever returns a workspace the
 * user is a member of, and a stale or tampered value falls back to the first
 * one they actually belong to instead of failing.
 *
 * It is not httpOnly, because there is nothing secret in a workspace id the
 * user can already see, and no permission follows from holding it.
 */
const COOKIE = 'ef_workspace';
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

export interface WorkspaceContext {
  workspaces: WorkspaceSummary[];
  current: WorkspaceSummary | null;
}

export async function readWorkspacePreference(): Promise<string | null> {
  try {
    const jar = await cookies();
    return jar.get(COOKIE)?.value ?? null;
  } catch {
    return null;
  }
}

/**
 * Resolves the workspace to show.
 *
 * `requested` (a query parameter) wins over the cookie, so a link to another
 * workspace works without changing the user's saved preference first.
 */
export async function getWorkspaceContext(requested?: string): Promise<WorkspaceContext> {
  const identity = await requireUser();
  const workspaces = await listWorkspacesForUser(identity.userId);

  if (workspaces.length === 0) {
    return { workspaces, current: null };
  }

  const preferred = requested ?? (await readWorkspacePreference());
  const current =
    workspaces.find((workspace) => workspace.id === preferred) ?? workspaces[0] ?? null;

  return { workspaces, current };
}

/**
 * Stores the chosen workspace.
 *
 * Membership is checked even though the value grants nothing, because writing
 * an id the user has no business with would leave a misleading cookie around
 * and make later reads harder to reason about.
 */
export async function selectWorkspace(workspaceId: string): Promise<void> {
  await requireWorkspaceMember(workspaceId);

  const jar = await cookies();
  jar.set(COOKIE, workspaceId, {
    sameSite: 'lax',
    secure: secureCookies(),
    path: '/',
    maxAge: ONE_YEAR_SECONDS,
  });
}

/** Throws if the id is not a workspace this user belongs to. */
export async function assertWorkspace(
  context: WorkspaceContext,
  workspaceId: string,
): Promise<WorkspaceSummary> {
  const workspace = context.workspaces.find((item) => item.id === workspaceId);

  if (!workspace) {
    throw new AppError('NOT_FOUND', 'Workspace not found.');
  }

  return workspace;
}
