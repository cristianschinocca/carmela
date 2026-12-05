import type { QueryClient } from "@tanstack/react-query";
import { catalogClient, type CatalogWorkspace } from "../catalog/catalogClient";

// Los datos se renuevan después de 30 segundos o al modificarse en esta terminal.
export const CACHE_FRESH_MS = 30_000;
export const workspaceKey = (userId: string) => ["workspaces", userId] as const;
export const loadWorkspaces = (client: QueryClient, userId: string) => client.fetchQuery({ queryKey: workspaceKey(userId), staleTime: CACHE_FRESH_MS, networkMode: "always", queryFn: () => catalogClient.workspaces() });
export function cachedSingleWorkspace(client: QueryClient, userId: string): CatalogWorkspace | undefined {
  const active = (client.getQueryData<CatalogWorkspace[]>(workspaceKey(userId)) ?? []).filter((item) => item.status === "active");
  return active.length === 1 ? active[0] : undefined;
}
export function invalidateWorkspaceViews(client: QueryClient, userId: string, workspaceId: string) {
  for (const kind of ["overview", "catalog", "product-stock", "stock-catalog", "team", "attendance", "sales-summary", "sales-report"]) {
    void client.invalidateQueries({ queryKey: [kind, userId, workspaceId] });
  }
}
