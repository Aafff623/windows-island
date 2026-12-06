import type { DeviceSample, PerformanceSample } from "./api.ts";

export const HISTORY_MS = 60_000;
export const PERFORMANCE_INTERVALS = [1_000, 2_000, 3_000, 5_000] as const;

export function appendSample(history: readonly PerformanceSample[], sample: PerformanceSample) {
  const previous = history[history.length - 1];
  if (previous && previous.timestamp > sample.timestamp) return [sample];
  return [...history.filter(item => item.timestamp > sample.timestamp - HISTORY_MS && item.timestamp < sample.timestamp), sample].slice(-61);
}

export function selectedDevice(devices: DeviceSample[] | null, preferred: string) {
  return devices?.find(item => item.id === preferred) ?? devices?.find(item => item.connected) ?? devices?.[0];
}

export function memoryPercent(sample: PerformanceSample) {
  return sample.memoryUsed !== null && sample.memoryTotal ? 100 * sample.memoryUsed / sample.memoryTotal : null;
}

export function formatBytes(value: number, locale: string) {
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  const unit = value > 0 ? Math.min(units.length - 1, Math.max(0, Math.floor(Math.log(value) / Math.log(1024)))) : 0;
  return `${(value / 1024 ** unit).toLocaleString(locale, { maximumFractionDigits: unit > 0 ? 1 : 0 })} ${units[unit]}`;
}

export function trendPath(history: readonly PerformanceSample[], latest: number, ceiling: number, get: (value: PerformanceSample) => number | null) {
  let previous = 0;
  let penDown = false;
  let path = "";
  for (const sample of history) {
    const value = get(sample);
    if (value === null || !Number.isFinite(value) || latest - sample.timestamp > HISTORY_MS) {
      penDown = false;
      continue;
    }
    const x = 120 * (1 - (latest - sample.timestamp) / HISTORY_MS);
    const y = 31 - 30 * Math.max(0, Math.min(1, value / ceiling));
    if (sample.timestamp - previous > sample.intervalMs * 2.2) penDown = false;
    path += `${penDown ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`;
    previous = sample.timestamp;
    penDown = true;
  }
  return path;
}
