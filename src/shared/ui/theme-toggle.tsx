'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useTranslations } from 'next-intl';

import { useIsHydrated } from '@/shared/hooks/use-is-hydrated';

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

const THEMES = ['light', 'dark', 'system'] as const;
type ThemeName = (typeof THEMES)[number];

const ICONS: Record<ThemeName, typeof Sun> = {
  light: Sun,
  dark: Moon,
  system: Monitor,
};

export function ThemeToggle() {
  const t = useTranslations('theme');
  const { theme, setTheme } = useTheme();

  // The stored theme is only known on the client; fall back to "system" for the
  // server render so the markup matches on hydration.
  const hydrated = useIsHydrated();

  const current: ThemeName =
    hydrated && THEMES.includes(theme as ThemeName) ? (theme as ThemeName) : 'system';
  const Icon = ICONS[current];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('label')}
          data-testid="theme-toggle"
        >
          <Icon aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{t('label')}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup
          value={current}
          onValueChange={(value) => setTheme(value)}
        >
          {THEMES.map((name) => {
            const ItemIcon = ICONS[name];
            return (
              <DropdownMenuRadioItem
                key={name}
                value={name}
                data-testid={`theme-option-${name}`}
              >
                <ItemIcon aria-hidden="true" className="size-4" />
                {t(name)}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
