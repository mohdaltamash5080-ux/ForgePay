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

/** Which part of the API the pages around here talk to. */
export const AreaProvider = createContext<{ apiBase: string; csrfToken: string } | null>(null);

export function useArea() {
  const area = use(AreaProvider);
  if (!area) throw new Error('useArea only works inside the dashboard or the admin pages');
  return area;
}

/** Loads data and refreshes it every few seconds while the tab is visible. */
export function useData<T>(path: string, refreshEvery = 5_000) {
  const { apiBase } = useArea();
  return useQuery({
    queryKey: ['area', apiBase, path],
    queryFn: () => api<T>(apiBase + path),
    refetchInterval: refreshEvery,
    placeholderData: keepPreviousData,
  });
}
