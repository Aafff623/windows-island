const en = {
  title: "Performance", cpu: "CPU", memory: "Memory", disks: "Disk", ethernet: "Ethernet", wifi: "Wi-Fi", gpus: "GPU",
  cpuBusyTime: "Share of processor time spent running, without frequency weighting.",
  frequency: (value: string) => `≈ ${value} GHz`, read: "Read", write: "Write", upload: "Upload", download: "Download",
  live: "Live", sampling: "Sampling…", unavailable: "Unavailable", disconnected: "Disconnected", noDevice: "No device",
  stale: "Waiting for a new sample", window: (seconds: number) => `Last 60 s · every ${seconds} s`,
  enabled: "Show Performance in the island", interval: "Sampling interval", seconds: (seconds: number) => `${seconds} s`,
  compact: "Show CPU and memory when collapsed", animate: "Animate chart updates", choices: "Choose an adapter or disk in its card.",
};

export type PerformanceText = typeof en;
export { en };

export const zhCN: PerformanceText = {
  title: "性能", cpu: "CPU", memory: "内存", disks: "磁盘", ethernet: "以太网", wifi: "Wi-Fi", gpus: "GPU",
  cpuBusyTime: "处理器非空闲时间占比，不按频率加权。",
  frequency: (value) => `约 ${value} GHz`, read: "读", write: "写", upload: "上传", download: "下载",
  live: "实时", sampling: "正在采样…", unavailable: "不可用", disconnected: "未连接", noDevice: "无设备",
  stale: "等待新数据", window: (seconds) => `最近 60 秒 · 每 ${seconds} 秒刷新`,
  enabled: "在岛上显示性能入口", interval: "采样间隔", seconds: (seconds) => `${seconds} 秒`,
  compact: "收起时显示 CPU 和内存", animate: "图表更新动画", choices: "有多个设备时，可在对应的指标卡内选择。",
};
