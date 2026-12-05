const en = {
  title: "File search", expand: "Open search window", downloads: "Official downloads",
  setup: "Install and start Everything. Island queries it through the bundled official SDK.",
  normal: "Local", ai: "AI search", privacy: "Converting sends your query text to your default AI provider. File results stay on this device.",
  example: "PDFs modified yesterday", convert: "Convert to query", cancel: "Cancel", query: "File name, path or Everything query",
  extension: "Extension", empty: "No matching files.", open: "Open", reveal: "Show in folder", copy: "Copy path",
  shelf: "Add to file shelf", copied: "Path copied.", added: "Added to the file shelf.", previous: "Previous", next: "Next",
  recommendation: {
    title: "Recommended island settings", hint: "Preview the shape, size, typography, position and controls before applying.",
    current: "Preview current settings", recommended: "Preview recommended settings", keep: "Keep current settings",
    apply: "Apply recommendation", restore: "Restore previous settings", error: "The settings choice could not be saved.",
  },
  errors: {
    clientMissing: "The bundled Everything SDK is missing. Reinstall Island.",
    notRunning: "Start the Everything desktop app and try again.", notReady: "Everything may still be indexing or unavailable. Try again when it is ready.",
    timeout: "Everything did not answer in time.", requestFailed: "File search could not complete the action.",
    invalidQuery: "Enter a search query and a valid extension.", invalidIntent: "The model returned an unsupported query. Try local search.",
    modelMissing: "Set a default model in AI settings, or use local search.", modelFailed: "AI conversion failed. You can still use local search.",
    pathUnavailable: "The file or folder could not be opened.",
  } as Record<string, string>,
};

export type FileSearchText = typeof en;
export { en };

export const zhCN: FileSearchText = {
  title: "搜索", expand: "打开独立搜索窗口", downloads: "官方下载",
  setup: "安装并启动 Everything；Island 通过内置的官方 SDK 查询。",
  normal: "本地搜索", ai: "AI 搜索", privacy: "转换时会把查询文字发送给默认模型服务。文件结果留在本机。",
  example: "昨天修改过的 PDF", convert: "转换成查询", cancel: "取消", query: "文件名、路径或 Everything 查询语法",
  extension: "后缀", empty: "没有匹配的文件。", open: "打开", reveal: "定位目录", copy: "复制路径",
  shelf: "加入文件中转", copied: "已复制路径。", added: "已加入文件中转。", previous: "上一页", next: "下一页",
  recommendation: {
    title: "灵动岛推荐配置", hint: "应用前可预览圆角、大小、字体、位置和交互配置。",
    current: "预览当前配置", recommended: "预览推荐配置", keep: "保留当前配置",
    apply: "应用推荐配置", restore: "恢复应用前的配置", error: "保存配置选择失败，请重试。",
  },
  errors: {
    clientMissing: "内置的 Everything SDK 缺失，请重新安装 Island。",
    notRunning: "请启动 Everything 桌面程序后重试。", notReady: "Everything 可能仍在建立索引或暂时不可用，稍后重试。",
    timeout: "Everything 响应超时。", requestFailed: "操作失败，请重试。",
    invalidQuery: "输入搜索条件，并检查后缀格式。", invalidIntent: "模型返回了不支持的查询，可以改用本地搜索。",
    modelMissing: "请在 AI 设置中选择默认模型，或使用本地搜索。", modelFailed: "AI 转换失败，仍可使用本地搜索。",
    pathUnavailable: "无法打开这个文件或目录。",
  },
};
