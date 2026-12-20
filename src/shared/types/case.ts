import { z } from 'zod';

export const CASE_STATUSES = [
  'open',
  'in_progress',
  'pending',
  'closed',
  'archived',
] as const;
export const CASE_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;

export type CaseStatus = (typeof CASE_STATUSES)[number];
export type CasePriority = (typeof CASE_PRIORITIES)[number];

/**
 * `caseType` and `jurisdiction` are free text on purpose. The product must not
 * assume one country or one legal system, so the UI offers suggestions and the
 * database accepts anything (docs/PRD.md §2).
 */
export const caseCreateSchema = z.object({
  projectId: z.uuid(),
  name: z.string().trim().min(1, 'required').max(200, 'tooLong'),
  caseNumber: z.string().trim().max(120, 'tooLong').optional().or(z.literal('')),
  caseType: z.string().trim().max(60, 'tooLong').optional().or(z.literal('')),
  jurisdiction: z.string().trim().max(120, 'tooLong').optional().or(z.literal('')),
  priority: z.enum(CASE_PRIORITIES).default('normal'),
  description: z.string().trim().max(4000, 'tooLong').optional().or(z.literal('')),
});

export type CaseCreateInput = z.infer<typeof caseCreateSchema>;

export interface CaseSummary {
  id: string;
  projectId: string;
  name: string;
  caseNumber: string | null;
  caseType: string;
  jurisdiction: string | null;
  status: CaseStatus;
  priority: CasePriority;
  description: string | null;
  evidenceCount: number;
  updatedAt: string;
}
