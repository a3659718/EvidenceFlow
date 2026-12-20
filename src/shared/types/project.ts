import { z } from 'zod';

/**
 * Project shapes.
 *
 * These zod schemas are the single source of truth: the form, the server
 * action and the database row all derive from them, so a field cannot drift
 * between the browser and the server (docs/ARCHITECTURE.md §3).
 */

export const PROJECT_STATUSES = ['active', 'archived', 'closed'] as const;
export const PROJECT_ROLES = ['owner', 'editor', 'contributor', 'viewer'] as const;

export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export const projectCreateSchema = z.object({
  workspaceId: z.uuid(),
  name: z.string().trim().min(1, 'required').max(120, 'tooLong'),
  description: z.string().trim().max(2000, 'tooLong').optional().or(z.literal('')),
  category: z.string().trim().max(60, 'tooLong').optional().or(z.literal('')),
});

export type ProjectCreateInput = z.infer<typeof projectCreateSchema>;

export interface ProjectSummary {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  category: string | null;
  status: ProjectStatus;
  isLocked: boolean;
  /** Null when the project is locked: counts are content, too. */
  caseCount: number | null;
  evidenceCount: number | null;
  role: ProjectRole;
  unlocked: boolean;
  updatedAt: string;
}
