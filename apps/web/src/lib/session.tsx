'use client';

import type { CurrentUser, MerchantSummary } from '@forgepay/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { createContext, use } from 'react';
import { api } from './api';

/** The logged-in user. A visitor without a session is sent to the login page. */
export const useMe = () =>
  useQuery({ queryKey: ['me'], queryFn: () => api<CurrentUser>('/auth/me') });

type MerchantContext = {
  me: CurrentUser;
  merchant: MerchantSummary;
  /** Start of this merchant's pages, e.g. "/dashboard/mer_123". */
  home: string;
  /** Start of this merchant's API addresses, e.g. "/merchants/mer_123". */
  apiBase: string;
};

export const MerchantProvider = createContext<MerchantContext | null>(null);

export function useMerchant(): MerchantContext {
  const context = use(MerchantProvider);
  if (!context) throw new Error('useMerchant only works inside the dashboard');
  return context;
}

/** Loads merchant data and refreshes it every few seconds while the tab is visible. */
export function useMerchantData<T>(path: string) {
  const { apiBase } = useMerchant();
  return useQuery({
    queryKey: ['merchant', apiBase, path],
    queryFn: () => api<T>(apiBase + path),
    refetchInterval: 5_000,
    placeholderData: keepPreviousData,
  });
}
