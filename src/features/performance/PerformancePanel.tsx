import type { ReactNode } from "react";
import { Activity, ArrowDown, ArrowUp, Cpu, HardDrive, MemoryStick, Network, Wifi } from "lucide-react";
import { useTranslation } from "../../i18n";
import type { IslandSettings } from "../appearance/types";
import type { DeviceKind, PerformanceSample } from "./api";
import { formatBytes, memoryPercent, selectedDevice, trendPath } from "./model";
import { usePerformanceFeed, useSamplingFailure } from "./usePerformance";
import "./PerformancePanel.css";

type Reading = (sample: PerformanceSample) => number | null;

function Sparkline({ history, primary, secondary }: { history: PerformanceSample[]; primary: Reading; secondary?: Reading }) {
  const last = history[history.length - 1];
  const maxRate = secondary ? Math.max(65_536, ...history.flatMap(sample => [primary(sample) ?? 0, secondary(sample) ?? 0])) : 100;
  const timestamp = last?.timestamp ?? 0;
  return <svg className="performance-chart" viewBox="0 0 120 32" preserveAspectRatio="none" aria-hidden="true">
    <path className="performance-chart__grid" d="M0 1H120 M0 16H120 M0 31H120" />
    <path d={trendPath(history, timestamp, maxRate, primary)} />
    {secondary && <path className="performance-chart__secondary" d={trendPath(history, timestamp, maxRate, secondary)} />}
  </svg>;
}

function PerformanceCard({ title, metricHint, icon, metric, detail, selector, children }: {
  title: string; metricHint?: string; icon: ReactNode; metric: ReactNode; detail: ReactNode; selector?: ReactNode; children: ReactNode;
}) {
  return <article className="performance-card">
    <header>{icon}<h3>{title}</h3>{selector}</header>
    <div className="performance-card__metric" title={metricHint}>{metric}</div>
    <div className="performance-card__detail">{detail}</div>
    {children}
  </article>;
}

const deviceKinds = ["disks", "ethernet", "wifi", "gpus"] as const;
const deviceIcons = { disks: HardDrive, ethernet: Network, wifi: Wifi, gpus: Activity };

export function PerformancePanel({ settings, onChoose }: {
  settings: IslandSettings; onChoose: (kind: DeviceKind, id: string) => void;
}) {
  const { performance: text, localeTag } = useTranslation();
  const { history, expired, failed } = usePerformanceFeed(true);
  const samplingFailed = useSamplingFailure();
  const latest = expired ? undefined : history[history.length - 1];
  const bytes = (value: number | null | undefined) => value == null ? "—" : formatBytes(value, localeTag);
  const speed = (value: number | null | undefined) => value == null ? "—" : `${bytes(value)}/s`;
  const percent = (value: number | null | undefined) => value == null ? "—" : `${Math.round(value)}%`;
  const unavailable = expired ? text.stale : !latest || latest.warming ? text.sampling : text.unavailable;

  return <section className="performance-panel" aria-label={text.title} data-animate={settings.performanceAnimate}>
    <div className="performance-grid">
      <PerformanceCard title={text.cpu} metricHint={text.cpuBusyTime} icon={<Cpu />} metric={percent(latest?.cpu)}
        detail={latest?.cpuGhz != null ? text.frequency(latest.cpuGhz.toLocaleString(localeTag, { maximumFractionDigits: 2 })) : unavailable}>
        <Sparkline history={history} primary={sample => sample.cpu} />
      </PerformanceCard>
      <PerformanceCard title={text.memory} icon={<MemoryStick />} metric={percent(latest && memoryPercent(latest))}
        detail={latest?.memoryUsed != null ? `${bytes(latest.memoryUsed)} / ${bytes(latest.memoryTotal)}` : unavailable}>
        <Sparkline history={history} primary={memoryPercent} />
      </PerformanceCard>
      {deviceKinds.map(kind => {
        const devices = latest?.[kind] ?? null;
        const shown = selectedDevice(devices, settings.performanceDevices[kind] ?? "");
        const isNetwork = kind === "ethernet" || kind === "wifi";
        const Icon = deviceIcons[kind];
        const value: Reading = sample => sample[kind]?.find(device => device.id === shown?.id)?.primary ?? null;
        const transmit: Reading = sample => sample[kind]?.find(device => device.id === shown?.id)?.secondary ?? null;
        const options = devices?.map(device => ({ id: device.id, label: device.label })) ?? [];
        const detail = shown?.connected === false ? text.disconnected
          : !shown ? devices ? text.noDevice : unavailable
          : kind === "disks" ? <><span className="performance-card__device">{shown.label}</span>
            <span>{text.read} {speed(shown.secondary)} · {text.write} {speed(shown.tertiary)}</span></> : shown.label;
        const metric = isNetwork && shown?.connected ? <span className="performance-network">
          <span aria-label={text.download}><ArrowDown />{speed(shown.primary)}</span>
          <span aria-label={text.upload}><ArrowUp />{speed(shown.secondary)}</span>
        </span> : percent(shown?.primary);
        return <PerformanceCard key={kind} title={text[kind]} icon={<Icon />} metric={metric} detail={detail}
          selector={options.length > 1 && <select aria-label={text[kind]} value={shown?.id ?? ""}
            onChange={event => onChoose(kind, event.target.value)}>
            {options.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>}>
          <Sparkline history={history} primary={value} secondary={isNetwork ? transmit : undefined} />
        </PerformanceCard>;
      })}
    </div>
    <footer><span>{samplingFailed || failed ? text.unavailable : expired ? text.stale : latest && !latest.warming ? text.live : text.sampling}</span>
      <span>{text.window(settings.performanceIntervalMs / 1000)}</span></footer>
  </section>;
}

export function CompactPerformance() {
  const { performance: text } = useTranslation();
  const { history, expired } = usePerformanceFeed(true);
  const failed = useSamplingFailure();
  const sample = expired || failed ? undefined : history[history.length - 1];
  const metric = (value: number | null | undefined) => value == null ? "—" : `${Math.round(value)}%`;
  return <span className="performance-compact" aria-label={text.title}>
    <span>{text.cpu} {metric(sample?.cpu)}</span><span>{text.memory} {metric(sample && memoryPercent(sample))}</span>
  </span>;
}
