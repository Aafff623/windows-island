import { invoke } from "@tauri-apps/api/core";

export type PaneQuotaResource = {
  resourceId: string;
  label: string;
  kind: "consumption" | "balance";
  unit: string;
  used?: number;
  limit?: number;
  remaining?: number;
  utilization?: number;
  resetsAt?: string;
  windowSeconds?: number;
  available?: boolean;
  estimated: boolean;
  observedAt?: string;
};

export type PaneQuotaProvider = {
  providerId: string;
  providerFamily: string;
  accountKey: string;
  accountLabel: string;
  productName: string;
  plan: string | null;
  observedAt?: string;
  cacheState: "live" | "stale" | "unknown";
  stale: boolean;
  resources: PaneQuotaResource[];
};

export type PaneQuotaSnapshot = {
  schema: "openusage.limits.v2";
  generatedAt: string;
  providers: PaneQuotaProvider[];
  errors: unknown[];
};

export type PaneQuotaState = {
  sourceStatus: "live" | "cached" | "unavailable" | "incompatible";
  sourceDetail: "unavailable" | "incompatible" | null;
  lastSuccessfulSync: number | null;
  snapshot: PaneQuotaSnapshot | null;
};

export function getPaneQuota() {
  return invoke<PaneQuotaState>("get_pane_quota");
}
