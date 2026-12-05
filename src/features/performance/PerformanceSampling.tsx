import { usePerformanceSampling } from "./usePerformance";
import type { SamplingMode } from "./api";

const reportFailure = () => console.error("Performance sampling is unavailable");

export function PerformanceSampling({ mode, interval }: { mode: SamplingMode; interval: number }) {
  usePerformanceSampling(mode, interval, reportFailure);
  return null;
}
