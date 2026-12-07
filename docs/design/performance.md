# 性能

性能是独立的一级页面。六张指标卡在常用宽度下组成三列，在窄处变为两列或一列。卡内保留设备名和读数，多个设备通过卡头选择。网络图实线表示下载，虚线表示上传，两条线共用量程。百分比始终是 0–100%。空档断线，零值保留。折叠显示默认关闭，启用后只采集 CPU 和内存。

## Windows 统计口径

| 指标 | 口径 |
| --- | --- |
| CPU | `Processor Information(_Total)\% Processor Time` 表示整机非空闲时间占比。PDH 无有效样本时，单处理器组用独立采集的 `GetSystemTimes` 差分继续计算同一口径。多处理器组仅使用 PDH 整机计数，失败时显示不可用，因为 `GetSystemTimes` 可能只覆盖一个组。`% Processor Utility` 会随频率缩放，不用于这里的时间占比。GHz 为各逻辑处理器用 `Processor Frequency × % Processor Performance` 换算后平均的估算值。 |
| 内存 | `GlobalMemoryStatusEx` 的物理总量减可用量。 |
| 磁盘 | `PhysicalDisk` 的实例给出 Windows 磁盘编号与已挂载盘符，活动率取 `100 − % Idle Time`，另读磁盘读写字节率。暂不查询驱动器温度或存储设备句柄。 |
| 网络 | `GetIfTable2` 的物理以太网与 Wi-Fi 接口，以接口 GUID 区分。使用 64 位字节计数与单调时间求差。断连、计数回退与长间隔重新建立基线。 |
| GPU | 合并 `GPU Engine` 中同一 LUID、物理索引和引擎节点的进程贡献，再取该适配器最忙节点。DXGI 只读取名称与标识。没有可确认的引擎样本时显示不可用。首版省略温度与厂商传感器。 |

Windows 10/11 的计数器和驱动覆盖可能不同。各指标独立降级。采样走后台线程，展开默认 1 秒，折叠按需 3 秒，其他页面及托盘隐藏期间不采集。真实时间戳驱动最近 60 秒的内存历史，停采期间不会补点。前端设置随既有岛屿设置存储，采样数据不写盘。

## 实现参考

- [Argus `33b9bd2f`](https://github.com/Ray-lea/Argus/tree/33b9bd2fe1a41edab1a43de687362a3c5d7f7809) 的采样调度、GPU 电源边界和同机 A/B 实验。Island 只读操作系统计数器和适配器元数据，不调用厂商遥测。
- [TrafficMonitor `930f1753`](https://github.com/zhongyang219/TrafficMonitor/tree/930f17533d6098989ebad62f210aa97d75ef174b/TrafficMonitor/PdhHardwareQuery) 的 PDH 句柄复用、按空闲时间计算磁盘活动和 CPU 频率换算。Island 按 LUID 和引擎节点区分 GPU，避免把不同适配器或同类不同引擎的值相加。
- 设备下拉与可读密度参考 [LiteMonitor](https://github.com/Diorser/LiteMonitor)。以上项目用作技术和交互参考，未移植其代码或素材。
