import type { PaneQuotaProvider } from "./paneQuotaApi";

export type PaneProductGroup = { product: string; plan: string | null; providers: PaneQuotaProvider[] };

export function groupPaneQuota(providers: readonly PaneQuotaProvider[]): PaneProductGroup[] {
  const groups = new Map<string, PaneProductGroup>();
  for (const provider of providers) {
    const key = `${provider.productName}\0${provider.plan ?? ""}`;
    const group = groups.get(key) ?? { product: provider.productName, plan: provider.plan, providers: [] };
    group.providers.push(provider);
    groups.set(key, group);
  }
  return [...groups.values()].sort((left, right) =>
    left.product.localeCompare(right.product) || (left.plan ?? "").localeCompare(right.plan ?? ""));
}
