import type { ComponentProps } from 'react';

import { cn } from '@/shared/utils/cn';

export function Label({ className, ...props }: ComponentProps<'label'>) {
  return (
    <label className={cn('block text-xs font-medium text-text-muted', className)} {...props} />
  );
}

const control =
  'w-full rounded-[var(--radius-sm)] border border-border-strong bg-bg px-3 py-2 text-sm text-text placeholder:text-text-muted/70 disabled:opacity-50';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(control, className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea className={cn(control, 'min-h-20 resize-y', className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(control, 'pr-8', className)} {...props} />;
}

/** Associated with its control through aria-describedby by the caller. */
export function FieldError({ className, ...props }: ComponentProps<'p'>) {
  return <p role="alert" className={cn('text-xs text-error', className)} {...props} />;
}
