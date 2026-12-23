'use client';

import type { LoginOptions } from '@forgepay/contracts';
import { useEffect, useState } from 'react';
import { api } from './api';

/** What this server allows. Null while asking, or if it cannot be reached. */
export function useLoginOptions(): LoginOptions | null {
  const [options, setOptions] = useState<LoginOptions | null>(null);
  useEffect(() => {
    api<LoginOptions>('/auth/options').then(setOptions, () => {
      // The page works without these hints, and its own requests explain what is wrong.
    });
  }, []);
  return options;
}
