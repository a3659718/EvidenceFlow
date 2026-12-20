/**
 * Two tenants with a full stack of records each, inserted as the service role
 * so the fixtures themselves are not subject to the policies under test.
 */
import type { TestDatabase, TestUser } from './harness';

export interface Tenant {
  user: TestUser;
  workspaceId: string;
  projectId: string;
  caseId: string;
  evidenceId: string;
  documentId: string;
  chunkId: string;
  entityId: string;
  chatSessionId: string;
}

interface SeedOptions {
  locked?: boolean;
}

export async function seedTenant(
  db: TestDatabase,
  email: string,
  label: string,
  options: SeedOptions = {},
): Promise<Tenant> {
  const user = await db.createUser(email);

  const [project] = await db.service<{ id: string }>(
    `insert into projects (workspace_id, name, owner_id, created_by, is_locked)
     values ($1, $2, $3, $3, $4)
     returning id`,
    [user.workspaceId, `${label} project`, user.id, options.locked ?? false],
  );
  const projectId = project!.id;

  await db.service(
    `insert into project_members (project_id, workspace_id, user_id, role)
     values ($1, $2, $3, 'owner')`,
    [projectId, user.workspaceId, user.id],
  );

  const [kase] = await db.service<{ id: string }>(
    `insert into cases (workspace_id, project_id, name, created_by)
     values ($1, $2, $3, $4) returning id`,
    [user.workspaceId, projectId, `${label} case`, user.id],
  );

  const [evidence] = await db.service<{ id: string }>(
    `insert into evidence (workspace_id, project_id, evidence_number, title,
                           sha256, storage_path, created_by)
     values ($1, $2, 'E-001', $3, $4, $5, $6)
     returning id`,
    [
      user.workspaceId,
      projectId,
      `${label} contract`,
      `${label}-hash`,
      `${user.workspaceId}/${projectId}/private.pdf`,
      user.id,
    ],
  );

  await db.service(
    `insert into evidence_case_links (workspace_id, project_id, evidence_id, case_id)
     values ($1, $2, $3, $4)`,
    [user.workspaceId, projectId, evidence!.id, kase!.id],
  );

  const [document] = await db.service<{ id: string }>(
    `insert into documents (workspace_id, project_id, evidence_id, mime_type, page_count)
     values ($1, $2, $3, 'application/pdf', 12)
     returning id`,
    [user.workspaceId, projectId, evidence!.id],
  );

  await db.service(
    `insert into document_pages (workspace_id, project_id, document_id, pdf_page, printed_page, content)
     values ($1, $2, $3, 12, '8', $4)`,
    [user.workspaceId, projectId, document!.id, `${label} page text`],
  );

  const [chunk] = await db.service<{ id: string }>(
    `insert into document_chunks (workspace_id, project_id, evidence_id, document_id,
                                  chunk_index, pdf_page, content)
     values ($1, $2, $3, $4, 0, 12, $5)
     returning id`,
    [
      user.workspaceId,
      projectId,
      evidence!.id,
      document!.id,
      `${label} confidential settlement amount`,
    ],
  );

  await db.service(
    `insert into document_embeddings (chunk_id, workspace_id, project_id, model, dim, embedding)
     values ($1, $2, $3, 'test-model', 1536,
             array_fill($4::real, array[1536])::extensions.vector)`,
    [chunk!.id, user.workspaceId, projectId, label === 'alice' ? 0.01 : 0.02],
  );

  const [entity] = await db.service<{ id: string }>(
    `insert into entities (workspace_id, project_id, name, entity_type, created_by)
     values ($1, $2, $3, 'person', $4) returning id`,
    [user.workspaceId, projectId, `${label} witness`, user.id],
  );

  const [session] = await db.service<{ id: string }>(
    `insert into ai_chat_sessions (workspace_id, project_id, title, created_by)
     values ($1, $2, $3, $4) returning id`,
    [user.workspaceId, projectId, `${label} chat`, user.id],
  );

  return {
    user,
    workspaceId: user.workspaceId,
    projectId,
    caseId: kase!.id,
    evidenceId: evidence!.id,
    documentId: document!.id,
    chunkId: chunk!.id,
    entityId: entity!.id,
    chatSessionId: session!.id,
  };
}

/** Grants a live unlock session, as the unlock endpoint does. */
export async function unlockProject(
  db: TestDatabase,
  tenant: Pick<Tenant, 'projectId'> & { user: TestUser },
  minutes = 60,
): Promise<string> {
  const [row] = await db.service<{ id: string }>(
    `insert into project_unlock_sessions (project_id, user_id, token_hash, expires_at)
     values ($1, $2, 'hash', now() + make_interval(mins => $3))
     returning id`,
    [tenant.projectId, tenant.user.id, minutes],
  );
  return row!.id;
}
