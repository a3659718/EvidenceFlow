import { Construction } from 'lucide-react';

import { cn } from '@/shared/utils/cn';

export interface NotImplementedProps {
  /** What the feature will do. */
  children: React.ReactNode;
  /** The milestone that will build it, e.g. "M6". */
  milestone: string;
  className?: string;
}

/**
 * A placeholder that says so.
 *
 * Unbuilt features are shown as disabled panels carrying the milestone that
 * will deliver them, never as buttons that look live and do nothing. Faking
 * completion is explicitly out of bounds for this project.
 */
export function NotImplemented({ children, milestone, className }: NotImplementedProps) {
  return (
    <div
      className={cn(
        'flex items-start gap-3 rounded-[var(--radius-md)] border border-dashed border-border-strong bg-surface-2/50 px-4 py-3 text-sm text-text-muted',
        className,
      )}
    >
      <Construction aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div>
        <p>{children}</p>
        <p className="mt-1 text-xs font-mono uppercase tracking-wide">{milestone}</p>
      </div>
    </div>
  );
}
