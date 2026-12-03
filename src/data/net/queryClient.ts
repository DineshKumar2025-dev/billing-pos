import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 30 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

export function employeeKey(schemaName: string, storeId: number, ...parts: unknown[]) {
  return ['employees', schemaName, storeId, ...parts] as const;
}

export function refreshEmployees(schemaName: string, storeId: number) {
  return queryClient.invalidateQueries({ queryKey: employeeKey(schemaName, storeId) });
}
