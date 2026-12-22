'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { useMerchant } from './session';

type Change = { path: string; method?: 'POST' | 'PATCH'; body?: object };

/** Sends a change for the current business, then refreshes what is on screen. */
export function useChange<Result, Input = void>(
  request: (input: Input) => Change,
  onSuccess?: (result: Result, input: Input) => void,
) {
  const { me, apiBase } = useMerchant();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Input) => {
      const { path, method = 'POST', body } = request(input);
      return api<Result>(apiBase + path, {
        method,
        csrfToken: me.csrfToken,
        ...(body && { body }),
      });
    },
    onSuccess: async (result, input) => {
      onSuccess?.(result, input);
      await queryClient.invalidateQueries({ queryKey: ['merchant', apiBase] });
    },
  });
}
