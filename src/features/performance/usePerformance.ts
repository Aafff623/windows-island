import { useEffect, useState } from "react";
import { listenPerformance, setPerformanceSampling, type PerformanceSample, type SamplingMode } from "./api";
import { appendSample } from "./model";

export function usePerformanceFeed(active: boolean) {
  const [history, setHistory] = useState<PerformanceSample[]>([]);
  const [failed, setFailed] = useState(false);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let timer: number | undefined;
    const subscription = listenPerformance((sample) => {
      if (disposed) return;
      setFailed(false);
      window.clearTimeout(timer);
      setExpired(false);
      setHistory(current => appendSample(current, sample));
      timer = window.setTimeout(() => setExpired(true), sample.intervalMs * 3);
    });
    timer = window.setTimeout(() => setExpired(true), 7_000);
    void subscription.catch(() => { if (!disposed) setFailed(true); });
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      void subscription.then(stop => stop()).catch(() => undefined);
    };
  }, [active]);
  return { history, failed, expired };
}

export function usePerformanceSampling(mode: SamplingMode, interval: number, onFailure: () => void) {
  useEffect(() => {
    let disposed = false;
    const synchronize = () => {
      const selected = document.visibilityState === "hidden" ? "off" : mode;
      void setPerformanceSampling(selected, interval).catch(() => {
        if (!disposed) onFailure();
      });
    };
    synchronize();
    if (mode !== "off") document.addEventListener("visibilitychange", synchronize);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", synchronize);
    };
  }, [interval, mode, onFailure]);
}
