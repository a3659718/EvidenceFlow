/**
 * Integration tests for the server stack: identity → guards → repositories,
 * against the real local driver.
 *
 * These run the same migrations and the same RLS policies the hosted database
 * will, so a query that the policies would reject fails here too. What they do
 * not cover is authentication: the local driver answers with a configured
 * identity (docs/KNOWN_ISSUES.md K9).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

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
const lockService = await import('@/server/services/project-lock');
const { unlockCookieName } = await import('@/server/security/unlock-cookie');
// Imported by path, not as 'next/headers': the vitest alias maps that
// specifier to this same file, so the application and the test share one jar.
const { __resetCookies, __getCookie } = await import('../stubs/next-headers');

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

/**
 * The local driver is one PGlite connection behind a serial queue, so a helper
 * called from inside another helper's callback waits for a queue position that
 * cannot come until it returns. That is a deadlock, and a deadlock in a queue
 * every request shares stops the whole server with no error anywhere.
 */
describe('database helpers', () => {
  it('refuses to nest one helper inside another', async () => {
    await expect(
      withUser(localUserId, async () => {
        await withUser(localUserId, async (db) => db.query('select 1'));
        return null;
      }),
    ).rejects.toThrow(/nest/i);
  });

  it('refuses a nested service call too', async () => {
    await expect(
      withService(async () => {
        await withService(async (db) => db.query('select 1'));
        return null;
      }),
    ).rejects.toThrow(/nest/i);
  });

  it('keeps working after a nested call was refused', async () => {
    const rows = await withUser(localUserId, (db) =>
      db.query<{ ok: number }>('select 1 as ok'),
    );
    expect(rows[0]?.ok).toBe(1);
  });

  it('reports the original error when a statement fails, not a rollback error', async () => {
    await expect(
      withUser(localUserId, async (db) => db.query('select * from no_such_table')),
    ).rejects.toThrow(/no_such_table/);
  });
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

    // A locked project with no password row is refused by migration 0015, so
    // the hash goes in first; this test is about the counts, not the password.
    await withService(async (db) => {
      await db.query(
        `insert into project_passwords (project_id, password_hash, set_by)
         values ($1, 'not-a-real-hash:counts-fixture', $2)`,
        [projectId, localUserId],
      );
      await db.query('update projects set is_locked = true where id = $1', [projectId]);
    });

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
      await withService(async (db) => {
        await db.query('update projects set is_locked = false where id = $1', [projectId]);
        await db.query('delete from project_passwords where project_id = $1', [projectId]);
      });
    }
  });
});

/**
 * The project lock, driven through the service the UI calls.
 *
 * next/headers is stubbed with a real cookie jar here, so these exercise the
 * whole mechanism: the service issues a cookie, the next query presents it, and
 * the database decides. A test that stopped at "the service returned" would not
 * notice the cookie never being used (docs/ACCEPTANCE_CRITERIA.md S3).
 */
describe('project lock', () => {
  const PASSWORD = 'a settlement in three parts';
  let projectId: string;

  beforeAll(async () => {
    const { workspaces } = await projectService.getProjectListView();
    projectId = await projectService.createProjectForUser({
      workspaceId: workspaces[0]!.id,
      name: `Lock Project ${Date.now()}`,
    });

    await caseService.createCaseInProject({ projectId, name: 'Locked case' });
  });

  beforeEach(() => {
    __resetCookies();
  });

  afterAll(async () => {
    await withService(async (db) => {
      await db.query('update projects set is_locked = false where id = $1', [projectId]);
      await db.query('delete from project_passwords where project_id = $1', [projectId]);
    });
    __resetCookies();
  });

  it('starts unlocked, with no password', async () => {
    const state = await lockService.getProjectLockState(projectId);

    expect(state.isLocked).toBe(false);
    expect(state.unlocked).toBe(true);
    expect(state.canManage).toBe(true);
  });

  it('rejects a password shorter than the policy allows', async () => {
    await expect(
      lockService.setProjectPassword(projectId, { password: 'short', confirm: 'short' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', message: 'passwordTooShort' });

    const state = await lockService.getProjectLockState(projectId);
    expect(state.isLocked).toBe(false);
  });

  it('rejects a confirmation that does not match', async () => {
    await expect(
      lockService.setProjectPassword(projectId, {
        password: PASSWORD,
        confirm: `${PASSWORD}!`,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', message: 'passwordMismatch' });
  });

  it('locks the project and leaves the owner holding a cookie', async () => {
    await lockService.setProjectPassword(projectId, {
      password: PASSWORD,
      confirm: PASSWORD,
    });

    expect(__getCookie(unlockCookieName(projectId))).toBeTruthy();

    const state = await lockService.getProjectLockState(projectId);
    expect(state.isLocked).toBe(true);
    expect(state.unlocked).toBe(true);
    expect(state.expiresAt).not.toBeNull();
  });

  it('stores an Argon2id hash, never the password', async () => {
    const stored = await withService((db) =>
      db.query<{ password_hash: string }>(
        'select password_hash from project_passwords where project_id = $1',
        [projectId],
      ),
    );

    const hash = stored[0]!.password_hash;
    expect(hash.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true);
    expect(hash).not.toContain(PASSWORD);
  });

  it('closes the project once the cookie is gone', async () => {
    // A fresh browser, no cookie: the project itself is still listed, its
    // contents are not.
    const view = await projectService.getProjectDetailView(projectId);
    expect(view.state).toBe('locked');

    await expect(guards.requireUnlocked(projectId)).rejects.toMatchObject({
      code: 'PROJECT_LOCKED',
    });
  });

  it('refuses the wrong password and records the attempt', async () => {
    await expect(
      lockService.unlockProject(projectId, { password: 'not the password' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', message: 'passwordWrong' });

    expect(__getCookie(unlockCookieName(projectId))).toBeUndefined();

    const logged = await withService((db) =>
      db.query<{ action: string; meta: Record<string, unknown> }>(
        `select action, meta from audit_logs
          where project_id = $1 and action = 'project.unlock_failed'`,
        [projectId],
      ),
    );

    expect(logged.length).toBeGreaterThan(0);
    // The attempted password must not be anywhere in the trail.
    expect(JSON.stringify(logged)).not.toContain('not the password');
  });

  it('accepts the right password and opens the contents again', async () => {
    await lockService.unlockProject(projectId, { password: PASSWORD });

    const view = await projectService.getProjectDetailView(projectId);
    expect(view.state).toBe('open');
    if (view.state !== 'open') return;
    expect(view.cases.length).toBeGreaterThan(0);
  });

  it('stops answering after five failed attempts by the same user', async () => {
    await withService((db) =>
      db.query(
        `delete from audit_logs
          where project_id = $1 and action in ('project.unlock_failed', 'project.unlock_blocked')`,
        [projectId],
      ),
    );

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(
        lockService.unlockProject(projectId, { password: `wrong ${attempt}` }),
      ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    }

    // The sixth is refused without the password even being checked, and the
    // right password is refused too — otherwise the limit would only slow down
    // an attacker who was already wrong.
    await expect(
      lockService.unlockProject(projectId, { password: PASSWORD }),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });

    const blocked = await withService((db) =>
      db.query(
        `select 1 from audit_logs
          where project_id = $1 and action = 'project.unlock_blocked'`,
        [projectId],
      ),
    );
    expect(blocked.length).toBeGreaterThan(0);

    await withService((db) =>
      db.query(
        `delete from audit_logs
          where project_id = $1 and action in ('project.unlock_failed', 'project.unlock_blocked')`,
        [projectId],
      ),
    );
  });

  /**
   * Guessing the current password through the change form is the same attack
   * as guessing it through the unlock form — and the more dangerous one, since
   * success there takes the project over for good. It was unlimited.
   */
  it('rate limits guesses made through the change-password form', async () => {
    await withService((db) =>
      db.query(
        `delete from audit_logs
          where project_id = $1 and action in ('project.unlock_failed', 'project.unlock_blocked')`,
        [projectId],
      ),
    );

    await lockService.unlockProject(projectId, { password: PASSWORD });

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(
        lockService.changeProjectPassword(projectId, {
          currentPassword: `wrong ${attempt}`,
          password: 'a brand new passphrase',
          confirm: 'a brand new passphrase',
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    }

    await expect(
      lockService.changeProjectPassword(projectId, {
        currentPassword: PASSWORD,
        password: 'a brand new passphrase',
        confirm: 'a brand new passphrase',
      }),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });

    await withService((db) =>
      db.query(
        `delete from audit_logs
          where project_id = $1 and action in ('project.unlock_failed', 'project.unlock_blocked')`,
        [projectId],
      ),
    );
  });

  it('locks again on request and clears the cookie', async () => {
    await lockService.unlockProject(projectId, { password: PASSWORD });
    expect(__getCookie(unlockCookieName(projectId))).toBeTruthy();

    await lockService.lockProjectNow(projectId);

    expect(__getCookie(unlockCookieName(projectId))).toBeUndefined();
    const view = await projectService.getProjectDetailView(projectId);
    expect(view.state).toBe('locked');
  });

  it('ends every other unlock when the password changes', async () => {
    await lockService.unlockProject(projectId, { password: PASSWORD });

    const before = await withService((db) =>
      db.query<{ id: string }>(
        'select id from project_unlock_sessions where project_id = $1 and revoked_at is null',
        [projectId],
      ),
    );
    expect(before.length).toBeGreaterThan(0);

    await lockService.changeProjectPassword(projectId, {
      currentPassword: PASSWORD,
      password: 'a different long passphrase',
      confirm: 'a different long passphrase',
    });

    const revoked = await withService((db) =>
      db.query<{ revoke_reason: string }>(
        `select revoke_reason from project_unlock_sessions
          where project_id = $1 and id = any($2::uuid[])`,
        [projectId, before.map((row) => row.id)],
      ),
    );
    expect(revoked.every((row) => row.revoke_reason === 'password_changed')).toBe(true);

    // The old password no longer works; the new one does.
    __resetCookies();
    await expect(
      lockService.unlockProject(projectId, { password: PASSWORD }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    await lockService.unlockProject(projectId, { password: 'a different long passphrase' });
    expect(__getCookie(unlockCookieName(projectId))).toBeTruthy();
  });

  it('removes the password only with the current one', async () => {
    await lockService.unlockProject(projectId, { password: 'a different long passphrase' });

    await expect(
      lockService.removeProjectPassword(projectId, { currentPassword: 'guess' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    await lockService.removeProjectPassword(projectId, {
      currentPassword: 'a different long passphrase',
    });

    const state = await lockService.getProjectLockState(projectId);
    expect(state.isLocked).toBe(false);
    expect(await lockService.getProjectLockState(projectId)).toMatchObject({
      unlocked: true,
    });

    const rows = await withService((db) =>
      db.query('select 1 from project_passwords where project_id = $1', [projectId]),
    );
    expect(rows).toEqual([]);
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
