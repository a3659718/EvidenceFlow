import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { Button } from '@/shared/ui/button';

export default async function NotFound() {
  const t = await getTranslations('errors');

  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="max-w-md text-center">
        <p className="font-mono text-sm text-text-muted">404</p>
        <h1 className="mt-2 text-xl font-semibold">{t('notFound')}</h1>
        <p className="mt-2 text-sm text-text-muted">{t('notFoundDescription')}</p>
        <Button asChild variant="outline" className="mt-6">
          <Link href="/">{t('backHome')}</Link>
        </Button>
      </div>
    </main>
  );
}
