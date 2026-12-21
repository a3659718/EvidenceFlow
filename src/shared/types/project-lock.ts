import { z } from 'zod';

/**
 * Project lock shapes.
 *
 * The password itself is never part of any DTO sent to the browser, and
 * neither is the hash. What travels back is only the state a UI needs to
 * decide what to show.
 */

/** Mirrors PASSWORD_MIN_LENGTH in src/server/security/password.ts. */
export const PROJECT_PASSWORD_MIN_LENGTH = 8;
export const PROJECT_PASSWORD_MAX_LENGTH = 1024;

const password = z
  .string()
  .min(PROJECT_PASSWORD_MIN_LENGTH, 'passwordTooShort')
  .max(PROJECT_PASSWORD_MAX_LENGTH, 'tooLong');

/**
 * `.trim()` is deliberately absent. A password is bytes the user chose, and
 * silently dropping a leading space would mean the one they typed when setting
 * it is not the one that gets stored.
 */
export const setProjectPasswordSchema = z
  .object({
    password,
    confirm: z.string(),
  })
  .refine((value) => value.password === value.confirm, {
    path: ['confirm'],
    message: 'passwordMismatch',
  });

export const changeProjectPasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'required'),
    password,
    confirm: z.string(),
  })
  .refine((value) => value.password === value.confirm, {
    path: ['confirm'],
    message: 'passwordMismatch',
  })
  .refine((value) => value.password !== value.currentPassword, {
    path: ['password'],
    message: 'passwordUnchanged',
  });

export const removeProjectPasswordSchema = z.object({
  currentPassword: z.string().min(1, 'required'),
});

/** Unlocking accepts any non-empty string: the policy applies when setting. */
export const unlockProjectSchema = z.object({
  password: z.string().min(1, 'required').max(PROJECT_PASSWORD_MAX_LENGTH, 'tooLong'),
});

export type SetProjectPasswordInput = z.infer<typeof setProjectPasswordSchema>;
export type ChangeProjectPasswordInput = z.infer<typeof changeProjectPasswordSchema>;
export type UnlockProjectInput = z.infer<typeof unlockProjectSchema>;

export interface ProjectLockState {
  projectId: string;
  /** A password is set and the project asks for it. */
  isLocked: boolean;
  /** This request holds a live unlock. */
  unlocked: boolean;
  /** Only an owner may set, change or remove the password. */
  canManage: boolean;
  idleLockMinutes: number;
  unlockTtlMinutes: number;
  /** Null unless this user holds a live session. */
  expiresAt: string | null;
  /** When inactivity alone will close it, which is usually sooner. */
  idleDeadline: string | null;
}
