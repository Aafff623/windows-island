import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { PerformancePanel } from "../../src/features/performance/PerformancePanel";
import { PerformanceSampling } from "../../src/features/performance/PerformanceSampling";
import type { PerformanceSample, SamplingMode } from "../../src/features/performance/api";
import { DEFAULT_SETTINGS } from "../../src/features/appearance/settings";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import "../../src/styles/tokens.css";
import "../../src/styles/base.css";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
const modes: SamplingMode[] = [];
let failSampling = false;
mockIPC((command, payload) => {
  if (command === "set_performance_sampling") {
    modes.push((payload as { request: { mode: SamplingMode } }).request.mode);
    if (failSampling) throw new Error("sampling unavailable");
  }
}, { shouldMockEvents: true });

localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
const host = document.querySelector<HTMLElement>("#fixture")!;
const results = document.querySelector<HTMLElement>("#results")!;
let setMode: (mode: SamplingMode) => void;

function Fixture() {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [mode, updateMode] = useState<SamplingMode>("full");
  setMode = updateMode;
  return <I18nProvider>
    <PerformanceSampling mode={mode} interval={1000} />
    <PerformancePanel settings={settings} onChoose={(kind, id) => setSettings(current => ({
      ...current, performanceDevices: { ...current.performanceDevices, [kind]: id },
    }))} />
  </I18nProvider>;
}

const check = (condition: unknown, label: string) => {
  if (!condition) throw new Error(label);
  results.textContent += `PASS ${label}\n`;
};
const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));

try {
  host.style.width = "550px";
  const root = createRoot(host);
  await act(async () => { root.render(<Fixture />); });
  check(host.querySelectorAll(".performance-card").length === 6 && host.textContent?.includes("正在采样"), "六个卡片从预热状态开始");
  const sample: PerformanceSample = {
    timestamp: Date.now(), intervalMs: 1000, warming: false, cpu: 0, cpuGhz: 4.26, memoryUsed: 2 ** 31, memoryTotal: 2 ** 32,
    ethernet: [], wifi: [{ id: "wifi", label: "Wi-Fi 6E", connected: false, primary: null, secondary: null, tertiary: null }],
    gpus: [{ id: "gpu", label: "RTX sample", connected: true, primary: 40, secondary: null, tertiary: null }],
    disks: [
      { id: "disk-a", label: "0 C:", connected: true, primary: 4, secondary: 10_000, tertiary: 100 },
      { id: "disk-b", label: "1 D:", connected: true, primary: 70, secondary: 20_000, tertiary: 200 },
    ],
  };
  await act(async () => { await emit("performance-sample", sample); });
  check(host.textContent?.includes("0%") && host.textContent.includes("未连接") && host.textContent.includes("无设备"), "区分零值、未连接和缺少设备");
  const selector = host.querySelector<HTMLSelectElement>('select[aria-label="磁盘"]')!;
  await act(async () => { selector.value = "disk-b"; selector.dispatchEvent(new Event("change", { bubbles: true })); });
  check(selector.value === "disk-b" && host.textContent?.includes("70%"), "切换选定的物理磁盘");
  await act(async () => { await emit("performance-sample", {
    ...sample, timestamp: sample.timestamp + 1000,
    disks: [sample.disks![0], { ...sample.disks![1], label: "1 D: E:" }],
  }); });
  const relabeled = host.querySelector<HTMLSelectElement>('select[aria-label="磁盘"]');
  check(relabeled?.value === "disk-b" && host.textContent?.includes("1 D: E:") && host.textContent?.includes("70%"), "磁盘标签变化后仍按稳定 ID 保持选择");
  await act(async () => { await emit("performance-sample", { ...sample, timestamp: sample.timestamp + 1500, disks: sample.disks!.slice(0, 1) }); });
  check(!host.querySelector('select[aria-label="磁盘"]') && host.textContent?.includes("4%"), "设备移除后使用可用设备");
  await act(async () => { await emit("performance-sample", {
    ...sample, timestamp: sample.timestamp + 2500, cpu: 37, cpuGhz: null,
    disks: [], ethernet: [], wifi: [], gpus: [],
  }); });
  check(host.textContent?.includes("37%") && !host.textContent.includes("GHz") && host.textContent.includes("无设备"), "CPU 回退值可用且缺失设备显示无设备");
  await act(async () => { await emit("performance-sample", { ...sample, timestamp: sample.timestamp + 3500 }); });
  const grid = host.querySelector(".performance-grid")!;
  const columns = () => getComputedStyle(grid).gridTemplateColumns.split(" ").length;
  check(columns() === 3, "宽布局三列");
  const darkColor = getComputedStyle(host.querySelector(".performance-card")!).color;
  host.dataset.tone = "light";
  await nextFrame();
  const lightColor = getComputedStyle(host.querySelector(".performance-card")!).color;
  check(darkColor !== lightColor, "深浅色主题使用不同的卡片文字颜色");
  host.style.width = "350px";
  await nextFrame();
  check(columns() === 2 && host.scrollWidth <= host.clientWidth, "浅色窄布局两列且无横向溢出");
  host.style.width = "215px";
  await nextFrame();
  check(columns() === 1, "极窄布局回到一列");
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 3500)); });
  check(host.textContent?.includes("等待新数据"), "过期样本显示等待新数据");
  failSampling = true;
  await act(async () => { setMode("compact"); });
  check(host.textContent?.includes("不可用"), "采样失败显示不可用");
  failSampling = false;
  await act(async () => { setMode("off"); });
  check(modes.join() === "full,compact,off", "采样按展开、收起和退出切换");
  document.documentElement.dataset.testResult = "passed";
} catch (error) {
  results.textContent += `FAIL ${String(error)}\n`;
  document.documentElement.dataset.testResult = "failed";
}
