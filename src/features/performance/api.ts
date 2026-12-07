import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type SamplingMode = "off" | "compact" | "full";
export type DeviceKind = "disks" | "ethernet" | "wifi" | "gpus";

export type DeviceSample = {
  id: string;
  label: string;
  connected: boolean;
  primary: number | null;
  secondary: number | null;
  tertiary: number | null;
};

export type PerformanceSample = {
  timestamp: number;
  intervalMs: number;
  warming: boolean;
  cpu: number | null;
  cpuGhz: number | null;
  memoryUsed: number | null;
  memoryTotal: number | null;
} & Record<DeviceKind, DeviceSample[] | null>;

export function setPerformanceSampling(mode: SamplingMode, intervalMs: number) {
  return isTauri() ? invoke<void>("set_performance_sampling", { request: { mode, intervalMs } }) : Promise.resolve();
}

export function listenPerformance(listener: (value: PerformanceSample) => void) {
  return isTauri() ? listen<PerformanceSample>("performance-sample", ({ payload }) => listener(payload)) : Promise.resolve(() => {});
}
