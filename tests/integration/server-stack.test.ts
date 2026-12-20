/**
 * Integration tests for the server stack: identity → guards → repositories,
 * against the real local driver.
 *
 * These run the same migrations and the same RLS policies the hosted database
 * will, so a query that the policies would reject fails here too. What they do
 * not cover is authentication: the local driver answers with a configured
 * identity (docs/KNOWN_ISSUES.md K9).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.EF_DATA_DRIVER = 'local';
process.env.EF_LOCAL_DATA_DIR = 'memory://server-stack';
process.env.EF_LOCAL_USER_EMAIL = 'stack@evidenceflow.test';
process.env.EF_LOCAL_SEED = 'true';

const { getLocalDatabase } = await import('@/server/db/local-database');
const { withService, withUser } = await import('@/server/db');
const { getIdentity } = await import('@/server/auth/identity');
const guards = await import('@/server/guards');
const projectService = await import('@/server/services/projects');
const caseService = await import('@/server/services/cases');
const { listEvidence } = await import('@/server/db/repositories/evidence');

let localUserId: string;
/** A second account, used to prove the queries are scoped rather than trusting. */
let otherUserId: string;
let otherProjectId: string;

beforeAll(async () => {
  const { userId } = await getLocalDatabase();
  localUserId = userId;

  otherUserId = await withService(async (db) => {
    const user = await db.maybeOne<{ id: string }>(
      "insert into auth.users (email) values ('outsider@evidenceflow.test') returning id",
    );
    return user!.id;
  });

  otherProjectId = await withUser(otherUserId, async (db) => {
    const workspace = await db.maybeOne<{ id: string }>(
      'select id from workspaces where owner_id = auth.uid()',
    );
    const project = await db.maybeOne<{ id: string }>(
      `insert into projects (workspace_id, name, owner_id, created_by)
       values ($1, 'Outsider Project', auth.uid(), auth.uid())
       returning id`,
      [workspace!.id],
    );
    return project!.id;
  });
}, 180_000);

afterAll(async () => {
  const { db } = await getLocalDatabase();
  await db.close();
});

describe('bootstrap', () => {
  it('applies every migration exactly once', async () => {
    const applied = await withService((db) =>
      db.query<{ name: string }>('select name from public.ef_local_migrations order by name'),
    );

    expect(applied.length).toBeGreaterThanOrEqual(13);
    expect(new Set(applied.map((row) => row.name)).size).toBe(applied.length);
  });

  it('creates the profile and workspace through the production trigger', async () => {
    const identity = await getIdentity();

    expect(identity?.email).toBe('stack@evidenceflow.test');
    // The stand-in must announce itself, so the UI cannot present it as a login.
    expect(identity?.isLocalStub).toBe(true);
  });

  it('loads the fictional example project', async () => {
    const view = await projectService.getProjectListView();

    expect(view.projects.length).toBeGreaterThan(0);
    expect(view.workspaces.length).toBe(1);
  });
});

describe('guards', () => {
  it('reports another account\'s project as not found, not forbidden', async () => {
    // FORBIDDEN would confirm the id exists. See docs/SECURITY.md T5.
    await expect(guards.requireProjectMember(otherProjectId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('reports a non-existent project the same way', async () => {
    await expect(
      guards.requireProjectMember('00000000-0000-0000-0000-000000000000'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('grants the owner write access to their own project', async () => {
    const { projects } = await projectService.getProjectListView();
    const access = await guards.requireProjectWriter(projects[0]!.id);

    expect(access.role).toBe('owner');
    expect(access.unlocked).toBe(true);
  });
});

describe('project detail', () => {
  it('returns cases and evidence for an unlocked project', async () => {
    const { projects } = await projectService.getProjectListView();
    const view = await projectService.getProjectDetailView(projects[0]!.id);

    expect(view.state).toBe('open');
    if (view.state !== 'open') return;

    expect(view.cases.length).toBeGreaterThan(0);
    expect(view.evidence.length).toBeGreaterThan(0);
  });

  it('never selects the private storage key', async () => {
    const { projects } = await projectService.getProjectListView();
    const evidence = await listEvidence(localUserId, projects[0]!.id);

    for (const item of evidence) {
      expect(Object.keys(item)).not.toContain('storagePath');
      expect(Object.keys(item)).not.toContain('storage_path');
    }
  });

  it('preserves recorded date precision instead of padding it to a day', async () => {
    const { projects } = await projectService.getProjectListView();
    const evidence = await listEvidence(localUserId, projects[0]!.id);
    const yearOnly = evidence.filter((item) => item.documentDatePrecision === 'year');

    expect(yearOnly.length).toBeGreaterThan(0);
  });

  it('withholds counts for a locked project rather than reporting zero', async () => {
    const { projects } = await projectService.getProjectListView();
    const projectId = projects[0]!.id;

    await withService((db) =>
      db.query('update projects set is_locked = true where id = $1', [projectId]),
    );

    try {
      const view = await projectService.getProjectDetailView(projectId);

      expect(view.state).toBe('locked');
      // Zero would read as "this project is empty", which is a false statement.
      expect(view.project.caseCount).toBeNull();
      expect(view.project.evidenceCount).toBeNull();

      // And the database refuses the contents even when asked directly.
      const leaked = await listEvidence(localUserId, projectId);
      expect(leaked).toEqual([]);
    } finally {
      await withService((db) =>
        db.query('update projects set is_locked = false where id = $1', [projectId]),
      );
    }
  });
});

describe('writes', () => {
  it('creates a project with an owner membership row', async () => {
    const { workspaces } = await projectService.getProjectListView();

    const projectId = await projectService.createProjectForUser({
      workspaceId: workspaces[0]!.id,
      name: `Integration Project ${Date.now()}`,
    });

    const members = await withUser(localUserId, (db) =>
      db.query<{ role: string }>('select role from project_members where project_id = $1', [
        projectId,
      ]),
    );

    expect(members).toEqual([{ role: 'owner' }]);
  });

  it('rejects an empty project name before touching the database', async () => {
    const { workspaces } = await projectService.getProjectListView();

    await expect(
      projectService.createProjectForUser({ workspaceId: workspaces[0]!.id, name: '   ' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('creates a case and finds it through the detail view', async () => {
    const { projects } = await projectService.getProjectListView();
    const projectId = projects.find((p) => p.role === 'owner')!.id;

    const caseId = await caseService.createCaseInProject({
      projectId,
      name: 'Integration Case',
      priority: 'high',
      caseType: '',
      jurisdiction: 'Test Jurisdiction',
    });

    const view = await caseService.getCaseDetailView(projectId, caseId);

    expect(view.case.name).toBe('Integration Case');
    expect(view.case.priority).toBe('high');
    // Free text, not an enum: the product must not assume one legal system.
    expect(view.case.jurisdiction).toBe('Test Jurisdiction');
    expect(view.case.caseType).toBe('custom');
  });

  it('refuses to create a case in a project the caller cannot write', async () => {
    await expect(
      caseService.createCaseInProject({ projectId: otherProjectId, name: 'Nope' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses a case id that belongs to a different project', async () => {
    const { projects } = await projectService.getProjectListView();
    const [first, second] = projects.filter((p) => p.role === 'owner');

    if (!first || !second) return;

    const caseId = await caseService.createCaseInProject({
      projectId: second.id,
      name: 'Cross-project case',
    });

    await expect(caseService.getCaseDetailView(first.id, caseId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
