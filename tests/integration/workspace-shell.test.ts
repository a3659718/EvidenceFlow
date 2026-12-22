/**
 * The M5 workspace shell against the real local driver: tab persistence, the
 * dashboard's totals, and the project lifecycle.
 *
 * `next/headers` is stubbed with a real cookie jar (see tests/stubs), so the
 * lock interacts with these the way it does in a browser rather than being
 * mocked out.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.EF_DATA_DRIVER = 'local';
process.env.EF_LOCAL_DATA_DIR = 'memory://workspace-shell';
process.env.EF_LOCAL_USER_EMAIL = 'shell@evidenceflow.test';
process.env.EF_LOCAL_SEED = 'true';

const { getLocalDatabase } = await import('@/server/db/local-database');
const { withService } = await import('@/server/db');
const projectService = await import('@/server/services/projects');
const lifecycle = await import('@/server/services/project-lifecycle');
const caseService = await import('@/server/services/cases');
const lockService = await import('@/server/services/project-lock');
const tabService = await import('@/server/services/workspace-tabs');
const { getDashboardView } = await import('@/server/services/dashboard');
const { __resetCookies } = await import('../stubs/next-headers');

const PASSWORD = 'the long quiet archive room';

let userId: string;
let workspaceId: string;
/** A throwaway project each lifecycle test can mutate without disturbing others. */
let scratchId: string;

async function newProject(name: string): Promise<string> {
  return projectService.createProjectForUser({ workspaceId, name: `${name} ${Date.now()}` });
}

beforeAll(async () => {
  const bootstrap = await getLocalDatabase();
  userId = bootstrap.userId;

  const { workspaces } = await projectService.getProjectListView();
  workspaceId = workspaces[0]!.id;
  scratchId = await newProject('Scratch');
}, 180_000);

afterAll(async () => {
  const { db } = await getLocalDatabase();
  await db.close();
});

describe('tab persistence', () => {
  let projectId: string;

  beforeAll(async () => {
    projectId = await newProject('Tabs');
    __resetCookies();
  });

  function tab(slug: string, title: string) {
    return {
      id: `t-${slug}`,
      type: 'cases' as const,
      title,
      href: `/projects/${projectId}/${slug}`,
      pinned: false,
    };
  }

  it('starts with no tabs', async () => {
    const state = await tabService.getTabState(projectId);

    expect(state.tabs).toEqual([]);
    expect(state.locked).toBe(false);
  });

  it('round-trips a tab set', async () => {
    await tabService.saveTabState(projectId, {
      tabs: [tab('cases', 'Cases'), tab('evidence', 'Evidence')],
      activeTabId: 't-cases',
    });

    const state = await tabService.getTabState(projectId);
    expect(state.tabs.map((item) => item.title)).toEqual(['Cases', 'Evidence']);
    expect(state.activeTabId).toBe('t-cases');
    expect(state.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('keeps one row per project rather than appending', async () => {
    await tabService.saveTabState(projectId, {
      tabs: [tab('cases', 'Cases')],
      activeTabId: 't-cases',
    });

    const rows = await withService((db) =>
      db.query('select id from workspace_tabs where project_id = $1', [projectId]),
    );

    expect(rows).toHaveLength(1);
  });

  /**
   * The blob round-trips through the browser, so an href that left the project
   * would be a link destination the user never chose (docs/SECURITY.md T10).
   */
  it('refuses an href outside the project', async () => {
    await expect(
      tabService.saveTabState(projectId, {
        tabs: [
          {
            id: 't-escape',
            type: 'cases',
            title: 'Elsewhere',
            href: 'https://example.test/steal',
            pinned: false,
          },
        ],
        activeTabId: null,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('refuses a tab type the application does not have', async () => {
    await expect(
      tabService.saveTabState(projectId, {
        tabs: [{ ...tab('cases', 'Cases'), type: 'graph' }],
        activeTabId: null,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  describe('while the project is locked', () => {
    beforeAll(async () => {
      await tabService.saveTabState(projectId, {
        tabs: [tab('cases', 'Loan repayment claim')],
        activeTabId: 't-cases',
      });

      await lockService.setProjectPassword(projectId, {
        password: PASSWORD,
        confirm: PASSWORD,
      });
      await lockService.lockProjectNow(projectId);
    });

    /**
     * A tab titled "Loan repayment claim" names a case. Returning it while the
     * project is locked would let the tab strip read out the case list that the
     * lock exists to withhold.
     */
    it('returns no tabs and says so', async () => {
      const state = await tabService.getTabState(projectId);

      expect(state.locked).toBe(true);
      expect(state.tabs).toEqual([]);
      expect(JSON.stringify(state)).not.toContain('Loan repayment claim');
    });

    it('refuses to save', async () => {
      await expect(
        tabService.saveTabState(projectId, { tabs: [], activeTabId: null }),
      ).rejects.toMatchObject({ code: 'PROJECT_LOCKED' });
    });

    it('brings the same tabs back after unlocking', async () => {
      await lockService.unlockProject(projectId, { password: PASSWORD });

      const state = await tabService.getTabState(projectId);
      expect(state.locked).toBe(false);
      expect(state.tabs.map((item) => item.title)).toEqual(['Loan repayment claim']);
    });
  });
});

describe('dashboard', () => {
  it('counts the seeded example project', async () => {
    const view = await getDashboardView();

    expect(view.workspace?.id).toBe(workspaceId);
    expect(view.totals.projects).toBeGreaterThan(0);
    expect(view.totals.cases).toBeGreaterThan(0);
    expect(view.totals.evidence).toBeGreaterThan(0);
  });

  /**
   * The database refuses a locked project's rows, so the totals shrink on their
   * own. A dashboard that only did that would under-report silently; the count
   * of excluded projects is what makes the figure honest.
   */
  it('excludes a locked project and reports how many were left out', async () => {
    const projectId = await newProject('Dashboard lock');
    await caseService.createCaseInProject({ projectId, name: 'Counted then hidden' });

    const before = await getDashboardView();

    await lockService.setProjectPassword(projectId, {
      password: PASSWORD,
      confirm: PASSWORD,
    });
    await lockService.lockProjectNow(projectId);

    const after = await getDashboardView();

    expect(after.totals.cases).toBe(before.totals.cases - 1);
    expect(after.totals.lockedProjects).toBeGreaterThan(before.totals.lockedProjects);
    // The project itself is still counted: its existence is not a secret.
    expect(after.totals.projects).toBe(before.totals.projects);
  });
});

describe('project lifecycle', () => {
  it('archives a project out of the default list and back again', async () => {
    await lifecycle.archiveProject(scratchId);

    const active = await projectService.getProjectListView();
    expect(active.projects.some((item) => item.id === scratchId)).toBe(false);
    expect(active.archivedCount).toBeGreaterThan(0);

    const archived = await projectService.getProjectListView({ status: 'archived' });
    expect(archived.projects.some((item) => item.id === scratchId)).toBe(true);

    await lifecycle.restoreProject(scratchId);
    const restored = await projectService.getProjectListView();
    expect(restored.projects.some((item) => item.id === scratchId)).toBe(true);
  });

  it('will not delete without the project name typed back', async () => {
    const projectId = await newProject('Delete guard');

    await expect(
      lifecycle.deleteProject(projectId, 'something else'),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', message: 'confirmationMismatch' });

    const list = await projectService.getProjectListView();
    expect(list.projects.some((item) => item.id === projectId)).toBe(true);
  });

  it('soft-deletes: the project leaves every list but its rows remain', async () => {
    const projectId = await newProject('Delete me');
    const project = (await projectService.getProjectListView()).projects.find(
      (item) => item.id === projectId,
    )!;
    await caseService.createCaseInProject({ projectId, name: 'Goes with it' });

    await lifecycle.deleteProject(projectId, project.name);

    const list = await projectService.getProjectListView({ status: 'all' });
    expect(list.projects.some((item) => item.id === projectId)).toBe(false);

    // Recoverable for the retention window: nothing was actually removed.
    const rows = await withService((db) =>
      db.query<{ deleted_at: string | null }>(
        'select deleted_at from projects where id = $1',
        [projectId],
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.deleted_at).not.toBeNull();

    const cases = await withService((db) =>
      db.query('select id from cases where project_id = $1', [projectId]),
    );
    expect(cases).toHaveLength(1);
  });

  /**
   * "I cannot read it but I can delete it" is not a lock. Archiving and
   * deleting both require the project to be open (docs/SECURITY.md §3.2).
   */
  it('refuses to archive or delete a locked project', async () => {
    const projectId = await newProject('Locked lifecycle');
    const project = (await projectService.getProjectListView()).projects.find(
      (item) => item.id === projectId,
    )!;

    await lockService.setProjectPassword(projectId, {
      password: PASSWORD,
      confirm: PASSWORD,
    });
    await lockService.lockProjectNow(projectId);

    await expect(lifecycle.archiveProject(projectId)).rejects.toMatchObject({
      code: 'PROJECT_LOCKED',
    });
    await expect(
      lifecycle.deleteProject(projectId, project.name),
    ).rejects.toMatchObject({ code: 'PROJECT_LOCKED' });
  });

  it('writes an audit entry for each lifecycle change', async () => {
    const projectId = await newProject('Audited');
    await lifecycle.archiveProject(projectId);
    await lifecycle.restoreProject(projectId);

    const entries = await withService((db) =>
      db.query<{ action: string }>(
        `select action from audit_logs
          where project_id = $1 and actor_id = $2
          order by id`,
        [projectId, userId],
      ),
    );

    expect(entries.map((row) => row.action)).toEqual([
      'project.archived',
      'project.restored',
    ]);
  });
});
