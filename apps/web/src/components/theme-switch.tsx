'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { setTheme, THEMES, useTheme } from '@/lib/theme';
import { cn } from './ui';

const OPTIONS = {
  system: { label: 'Match system', Icon: Monitor },
  light: { label: 'Light', Icon: Sun },
  dark: { label: 'Dark', Icon: Moon },
};

export function ThemeSwitch() {
  const current = useTheme();
  return (
    <div
      role="group"
      aria-label="Theme"
      className="inline-flex rounded-md border border-line p-0.5"
    >
      {THEMES.map((theme) => {
        const { label, Icon } = OPTIONS[theme];
        return (
          <button
            key={theme}
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={current === theme}
            onClick={() => setTheme(theme)}
            className={cn(
              'grid size-8 place-items-center rounded-sm text-muted hover:text-ink',
              current === theme && 'bg-line text-ink',
            )}
          >
            <Icon aria-hidden="true" className="size-4" />
          </button>
        );
      })}
    </div>
  );
}
