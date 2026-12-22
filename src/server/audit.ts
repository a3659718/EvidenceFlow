import 'server-only';

import { headers } from 'next/headers';

import { withService } from '@/server/db';
import { hashClientAddress } from '@/server/security/tokens';

/**
 * The audit log.
 *
 * Writes go through the service role because a user must not be able to edit
 * or delete their own trail; reading is restricted to workspace admins by the
 * policy in migration 0012.
 *
 * What must never reach this table: passwords, unlock tokens, document text,
 * or any field copied wholesale from a request body. `meta` is for the few
 * named values each action needs (docs/SECURITY.md T11).
 */
export type AuditAction =
  | 'project.password_set'
  | 'project.password_changed'
  | 'project.password_removed'
  | 'project.unlocked'
  | 'project.unlock_failed'
  | 'project.unlock_blocked'
  | 'project.locked'
  | 'project.archived'
  | 'project.restored'
  | 'project.deleted'
  | 'evidence.uploaded'
  | 'evidence.duplicate_rejected'
  | 'evidence.downloaded'
  | 'annotation.created'
  | 'annotation.deleted'
  | 'citation.created'
  | 'evidence.processed';

export interface AuditEntry {
  workspaceId?: string | null;
  projectId?: string | null;
  actorId: string | null;
  action: AuditAction;
  targetType?: string | null;
  targetId?: string | null;
  meta?: Record<string, string | number | boolean | null>;
}

/**
 * The caller's address and user agent, as far as they can be trusted.
 *
 * x-forwarded-for is client-settable unless a proxy overwrites it, so the value
 * recorded here is a hint for an investigator, never an access decision.
 */
async function requestContext(): Promise<{ ipHash: string | null; userAgent: string | null }> {
  try {
    const headerList = await headers();
    const forwarded = headerList.get('x-forwarded-for');
    const address = forwarded?.split(',')[0]?.trim() ?? null;

    return {
      ipHash: hashClientAddress(address),
      // Bounded: a header is attacker-controlled input and this column is read
      // by humans.
      userAgent: headerList.get('user-agent')?.slice(0, 256) ?? null,
    };
  } catch {
    return { ipHash: null, userAgent: null };
  }
}

export async function recordAudit(entry: AuditEntry): Promise<void> {
  const { ipHash, userAgent } = await requestContext();

  await withService(async (db) => {
    await db.query(
      `insert into audit_logs
         (workspace_id, project_id, actor_id, action, target_type, target_id,
          ip_hash, user_agent, meta)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
      [
        entry.workspaceId ?? null,
        entry.projectId ?? null,
        entry.actorId,
        entry.action,
        entry.targetType ?? null,
        entry.targetId ?? null,
        ipHash,
        userAgent,
        JSON.stringify(entry.meta ?? {}),
      ],
    );
  });
}

/**
 * How many times this user has failed to unlock this project inside the
 * window, and when the oldest of those attempts falls out of it.
 *
 * The audit log is the rate limiter's store on purpose. A counter on the
 * project would be shared by every member, which would let one member lock
 * everyone else out by failing on purpose; counting per user cannot be used
 * that way (docs/SECURITY.md §3.2).
 */
export async function countRecentUnlockFailures(
  projectId: string,
  userId: string,
  windowMinutes: number,
): Promise<{ failures: number; oldestAt: Date | null }> {
  return withService(async (db) => {
    const row = await db.maybeOne<{ failures: number; oldest_at: Date | null }>(
      `select count(*)::int as failures, min(created_at) as oldest_at
         from audit_logs
        where project_id = $1
          and actor_id = $2
          and action = 'project.unlock_failed'
          and created_at > now() - make_interval(mins => $3)`,
      [projectId, userId, windowMinutes],
    );

    return { failures: row?.failures ?? 0, oldestAt: row?.oldest_at ?? null };
  });
}
