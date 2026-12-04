export type SettingsBehaviorText = {
  title: string;
  /** Settings open in their own window instead of as a page of the island. */
  detachedSettings: string;
  detachedSettingsHint: string;
  sidebarMode: string;
  sidebarModeHint: string;
  sidebarAuto: string;
  sidebarExpanded: string;
  sidebarCompact: string;
  trayVisible: string;
  trayVisibleHint: string;
  traySaveFailed: string;
  trayUpdateFailed: (reason: string) => string;
};

export const zhCN: SettingsBehaviorText = {
  title: "启动与语言",
  detachedSettings: "独立设置窗口",
  detachedSettingsHint: "关闭时设置作为岛屿的一页打开",
  sidebarMode: "设置侧栏",
  sidebarModeHint: "自动模式在窄窗口中只显示图标",
  sidebarAuto: "自动",
  sidebarExpanded: "展开",
  sidebarCompact: "紧凑",
  trayVisible: "在通知区域显示图标",
  trayVisibleHint: "隐藏后可在这里恢复，或再次启动 AI Native Island 打开设置找回",
  traySaveFailed: "未能保存图标偏好，下次启动可能恢复显示",
  trayUpdateFailed: (reason) => `未能更改托盘图标：${reason}`,
};

export const en: SettingsBehaviorText = {
  title: "Startup & language",
  detachedSettings: "Separate settings window",
  detachedSettingsHint: "When off, settings open as a page of the island",
  sidebarMode: "Settings sidebar",
  sidebarModeHint: "Auto uses icons only when space is limited",
  sidebarAuto: "Auto",
  sidebarExpanded: "Expanded",
  sidebarCompact: "Compact",
  trayVisible: "Show icon in the notification area",
  trayVisibleHint: "Restore it here, or launch AI Native Island again to open settings",
  traySaveFailed: "Could not save this preference; the icon may reappear next time",
  trayUpdateFailed: (reason) => `Could not change the tray icon: ${reason}`,
};
