import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@cortex/platform-ui';

export interface Me { id: string; name: string; isSuperadmin: boolean; isAnonymous: boolean }

export function useMe() {
  return useQuery({ queryKey: ['me'], retryOnMount: false, queryFn: () => apiFetch<{ user: Me | null }>('/api/me').then((r) => r.user) });
}
