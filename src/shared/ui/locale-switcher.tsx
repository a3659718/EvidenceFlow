'use client';

import { Languages } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { setLocale } from '@/shared/i18n/actions';
import { localeLabels, locales, type Locale } from '@/shared/i18n/config';

import { Button } from './button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './dropdown-menu';

export function LocaleSwitcher() {
  const t = useTranslations('locale');
  const active = useLocale();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function onSelect(value: string) {
    startTransition(async () => {
      await setLocale(value as Locale);
      // Re-render server components so the new messages take effect.
      router.refresh();
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('switchTo')}
          disabled={isPending}
          data-testid="locale-switcher"
        >
          <Languages aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{t('label')}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={active} onValueChange={onSelect}>
          {locales.map((locale) => (
            <DropdownMenuRadioItem
              key={locale}
              value={locale}
              data-testid={`locale-option-${locale}`}
            >
              {localeLabels[locale]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
