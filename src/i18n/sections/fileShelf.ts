export type FileShelfText = {
  title: string;
  /** The note a new user finds on the shelf: its file name (without .txt) and its text. */
  welcomeFileName: string;
  welcomeContent: string;
  clear: string;
  confirmClear: string;
  empty: string;
  /** Under the empty message: the shelf keeps references, not copies. */
  emptyNote: string;
  /** Under the tiles: how to take files back out. */
  dropHint: string;
  /** The open place after a few tiles, where more files can be dropped. */
  moreSlot: string;
  folder: string;
  missing: string;
  copyItem: string;
  copied: string;
  reveal: string;
  removeItem: string;
  alreadyOnShelf: string;
  unreachable: string;
  pin: string;
  unpin: string;
  searchPlaceholder: string;
  searchLabel: string;
  clearSearch: string;
  emptySearch: string;
  selectedCount: (count: number) => string;
  copySelected: string;
  removeSelected: string;
  clearSelection: string;
  nearby: string;
  refreshDevices: string;
  noDevices: string;
  send: string;
  sending: string;
  waiting: string;
  done: string;
  failed: string;
  cancelled: string;
  cancelSend: string;
  incoming: string;
  receiving: string;
  openReceiveWindow: string;
  accept: string;
  decline: string;
  fileCount: (count: number) => string;
  totalSize: string;
  transferError: string;
  serviceStarting: string;
  noQueue: string;
  chooseFiles: string;
  queuedFiles: string;
  receivePending: string;
  receivedOf: (received: string, total: string) => string;
  deviceName: string;
  portLabel: string;
  networkRestart: string;
  cancelReceive: string;
  receiveDir: string;
  changeReceiveDir: string;
  copyFiles: string;
  saveSettings: string;
  settingsLabel: string;
  settingsSaved: string;
  shelfMode: string;
  lanMode: string;
  useShelfFiles: string;
  history: string;
  historyEmpty: string;
  receivedDone: string;
  copiedToClipboard: string;
  openReceiveDir: string;
  revealInFolder: string;
  backToTransfer: string;
  sentTo: string;
  receivedFrom: string;
  lanHelp: {
    title: string;
    islandDevices: string;
    otherDevices: string;
    steps: readonly string[];
    officialDownload: string;
  };
};

export const zhCN: FileShelfText = {
  title: "文件传输",
  welcomeFileName: "欢迎使用文件中转",
  welcomeContent: `你好！这里是文件中转。

把文件或文件夹拖到小岛上，它们会先放在这里；需要的时候再从这里拖到别的窗口、聊天框或文件夹里。

文件中转只记下文件的位置，不会复制或移动文件本身。
看完可以把这个文件移出中转，它不会再出现。
`,
  clear: "清空文件中转",
  confirmClear: "确认清空（不会删除文件）",
  empty: "把文件拖到岛上，就会暂存在这里",
  emptyNote: "只记住位置，不复制文件；移除也不会删掉原文件",
  dropHint: "松开鼠标，加入文件中转",
  moreSlot: "还能再放",
  folder: "文件夹",
  missing: "已失效",
  copyItem: "复制文件，可直接粘贴",
  copied: "已复制",
  reveal: "在文件夹中显示",
  removeItem: "从文件中转移除（不会删除文件）",
  alreadyOnShelf: "已在列表中",
  unreachable: "无法访问",
  pin: "置顶（不会被自动清理）",
  unpin: "取消置顶",
  searchPlaceholder: "搜索文件名或路径",
  searchLabel: "搜索文件中转",
  clearSearch: "清除搜索",
  emptySearch: "没有匹配的文件",
  selectedCount: (count) => `已选 ${count} 个`,
  copySelected: "复制所选文件",
  removeSelected: "从文件中转移除所选（不会删除文件）",
  clearSelection: "取消选择",
  nearby: "附近的设备",
  refreshDevices: "刷新设备",
  noDevices: "还没有发现设备。请确认双方在同一局域网，并在对方设备上打开小岛或 LocalSend。",
  send: "发送",
  sending: "正在发送",
  waiting: "等待对方接收",
  done: "发送完成",
  failed: "发送失败",
  cancelled: "已取消",
  cancelSend: "取消发送",
  incoming: "收到文件请求",
  receiving: "正在接收",
  openReceiveWindow: "打开接收窗口",
  accept: "接收",
  decline: "拒绝",
  fileCount: (count) => `${count} 个文件`,
  totalSize: "总大小",
  transferError: "传输出错",
  serviceStarting: "正在启动局域网服务…",
  noQueue: "选好文件后，点击设备旁的「发送」。",
  chooseFiles: "选择文件",
  queuedFiles: "待发送文件",
  receivePending: "等待你确认",
  receivedOf: (received, total) => `${received} / ${total}`,
  deviceName: "设备名称",
  portLabel: "接收端口",
  networkRestart: "设备名和端口在重启应用后生效。",
  cancelReceive: "取消接收",
  receiveDir: "接收目录",
  changeReceiveDir: "更改目录",
  copyFiles: "复制文件",
  saveSettings: "保存设置",
  settingsLabel: "局域网设置",
  settingsSaved: "已保存，重启应用后端口和名称生效",
  shelfMode: "文件中转",
  lanMode: "局域网设备",
  useShelfFiles: "使用文件中转里的文件",
  history: "传输历史",
  historyEmpty: "还没有传输记录",
  receivedDone: "接收完成",
  copiedToClipboard: "已复制到剪贴板",
  openReceiveDir: "打开接收目录",
  revealInFolder: "在文件夹中显示",
  backToTransfer: "返回传输",
  sentTo: "发送给",
  receivedFrom: "来自",
  lanHelp: {
    title: "局域网传输帮助",
    islandDevices: "小岛已内置传输功能。两台运行小岛的电脑可以直接互传，无需另装 LocalSend。",
    otherDevices: "手机、平板或没有小岛的电脑，安装并打开官方 LocalSend 即可和小岛互传。",
    steps: [
      "让两台设备连接到同一局域网，并打开小岛或 LocalSend。",
      "在小岛的「局域网设备」里选择文件，或使用文件中转里的文件，再点设备旁的「发送」。",
      "在接收设备上确认。手机发给电脑时，在 LocalSend 选择小岛，再在小岛上点「接收」。",
      "找不到设备时，先点刷新，并检查防火墙或访客 Wi-Fi 是否阻止设备互访。",
    ],
    officialDownload: "LocalSend 官网下载",
  },
};

export const en: FileShelfText = {
  title: "File transfer",
  welcomeFileName: "Welcome to the file shelf",
  welcomeContent: `Hi! This is the file shelf.

Drop files or folders on the island to park them here, then drag them out into another window, a chat or a folder when you need them.

The shelf only remembers where files are; it never copies or moves them.
Remove this note from the shelf once you have read it; it will not come back.
`,
  clear: "Clear shelf",
  confirmClear: "Confirm clear (files are kept)",
  empty: "Drop files on the island to keep them here",
  emptyNote: "Only the location is kept, never a copy; removing leaves the file alone",
  dropHint: "Release to add to the shelf",
  moreSlot: "Room for more",
  folder: "Folder",
  missing: "Missing",
  copyItem: "Copy the file to paste elsewhere",
  copied: "Copied",
  reveal: "Show in folder",
  removeItem: "Remove from shelf (the file is kept)",
  alreadyOnShelf: "Already on the shelf",
  unreachable: "Unavailable",
  pin: "Pin (kept by auto cleanup)",
  unpin: "Unpin",
  searchPlaceholder: "Search name or path",
  searchLabel: "Search the file shelf",
  clearSearch: "Clear search",
  emptySearch: "No matching files",
  selectedCount: (count) => `${count} selected`,
  copySelected: "Copy selected files",
  removeSelected: "Remove selected from shelf (files are kept)",
  clearSelection: "Clear selection",
  nearby: "Nearby devices",
  refreshDevices: "Refresh devices",
  noDevices: "No devices found. Check that both devices are on the same local network and that Island or LocalSend is open on the other device.",
  send: "Send",
  sending: "Sending",
  waiting: "Waiting for the receiver",
  done: "Sent",
  failed: "Send failed",
  cancelled: "Cancelled",
  cancelSend: "Cancel send",
  incoming: "Incoming file request",
  receiving: "Receiving files",
  openReceiveWindow: "Open receive window",
  accept: "Accept",
  decline: "Decline",
  fileCount: (count) => `${count} ${count === 1 ? "file" : "files"}`,
  totalSize: "Total size",
  transferError: "Transfer error",
  serviceStarting: "Starting the LAN service…",
  noQueue: "Choose files, then click Send next to a device.",
  chooseFiles: "Choose files",
  queuedFiles: "Files to send",
  receivePending: "Waiting for you",
  receivedOf: (received, total) => `${received} / ${total}`,
  deviceName: "Device name",
  portLabel: "Receive port",
  networkRestart: "Restart the app to apply the device name and port.",
  cancelReceive: "Cancel receiving",
  receiveDir: "Receive folder",
  changeReceiveDir: "Change folder",
  copyFiles: "Copy files",
  saveSettings: "Save settings",
  settingsLabel: "LAN settings",
  settingsSaved: "Saved; restart the app to apply the port and name",
  shelfMode: "File shelf",
  lanMode: "LAN devices",
  useShelfFiles: "Use files from the shelf",
  history: "Transfer history",
  historyEmpty: "No transfers yet",
  receivedDone: "Received",
  copiedToClipboard: "Copied to the clipboard",
  openReceiveDir: "Open receive folder",
  revealInFolder: "Show in folder",
  backToTransfer: "Back to transfer",
  sentTo: "Sent to",
  receivedFrom: "From",
  lanHelp: {
    title: "Local network transfer help",
    islandDevices: "Island has built-in file transfer. Two PCs running Island can transfer directly without installing LocalSend separately.",
    otherDevices: "On a phone, tablet, or computer without Island, install and open the official LocalSend app.",
    steps: [
      "Connect both devices to the same local network and open Island or LocalSend.",
      "In Island, open LAN devices, choose files or use the file shelf, then select Send next to the device.",
      "Confirm on the receiving device. To send from your phone, select Island in LocalSend, then select Accept in Island.",
      "If the device is missing, refresh the list and check whether the firewall or guest Wi‑Fi blocks communication between devices.",
    ],
    officialDownload: "Official LocalSend download",
  },
};
