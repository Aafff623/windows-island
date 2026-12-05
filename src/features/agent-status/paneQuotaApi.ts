export type PaneQuotaResource = {
  resourceId: string;
  label: string;
  kind: "consumption" | "balance";
  unit: string;
  used?: number | null;
  limit?: number | null;
  remaining?: number | null;
  utilization?: number | null;
  resetsAt?: string | null;
  windowSeconds?: number | null;
  available?: boolean | null;
  estimated: boolean;
  unlimited?: boolean | null;
  observedAt?: string | null;
};

export type PaneQuotaProvider = {
  providerId: string;
  providerFamily: string;
  accountKey: string;
  accountLabel: string;
  productName: string;
  plan: string | null;
  observedAt?: string | null;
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

export type PaneSharedSource = {
  id: string;
  label: string;
  lastSuccessfulSync: number | null;
  expiresAt: number;
  status: string;
  snapshot: PaneQuotaSnapshot | null;
};
