export type TranslatorText = {
  label: string;
  title: string;
  subtitle: string;
  settings: string;
  closeLabel: string;
  credentialHint: string;
  provider: string;
  providers: {
    deepseek: string;
    volcengine: string;
    dashscope: string;
    moonshot: string;
    siliconflow: string;
    openai: string;
    custom: string;
    google: string;
    mymemory: string;
  };
  keylessHint: string;
  baseUrl: string;
  baseUrlHint: string;
  model: string;
  modelDefault: (model: string) => string;
  modelRequired: string;
  secret: string;
  replaceSecret: string;
  enterSecret: string;
  saveSecret: string;
  deleteSecret: string;
  shortcut: string;
  pressShortcut: string;
  shortcutHint: string;
  direction: string;
  auto: string;
  zhEn: string;
  enZh: string;
  chinese: string;
  english: string;
  bilingual: string;
  source: string;
  placeholder: string;
  paste: string;
  result: string;
  copy: string;
  copied: string;
  clearSource: string;
  loading: string;
  emptyResult: string;
  configureSecret: string;
  enterHint: string;
  translate: string;
  emptyClipboard: string;
  panelPlaceholder: string;
  emptySource: string;
  tooLong: string;
  clipboard: (text: string) => string;
  aiTitle: string;
  inputLabel: string;
  aiChat: string;
  promptCards: string;
  translateCardHint: string;
  explainCardHint: string;
  translatePrompt: string;
  explainPrompt: string;
  newChat: string;
  expandWindow: string;
  expandFailed: string;
  pinWindow: string;
  pinFailed: string;
  copyFailed: string;
  history: string;
  historyEmpty: string;
  historyPrompts: string;
  historyDelete: (title: string) => string;
  backToChat: string;
  thinking: string;
  toolCalls: string;
  webSearchTool: string;
  toolStates: { queued: string; running: string; success: string; error: string; cancelled: string };
  stopped: string;
  historyUpdated: string;
  historyBranched: string;
  historySaveFailed: string;
  chat: string;
  explain: string;
  ask: string;
  explainAction: string;
  send: string;
  stop: string;
  clearChat: string;
  answer: string;
  providersTitle: string;
  providersHint: string;
  addProvider: string;
  defaultLabel: string;
  preset: string;
  name: string;
  test: string;
  testing: string;
  testOk: string;
  deleteProvider: string;
  edit: string;
  save: string;
  cancel: string;
  savedKey: string;
  noKey: string;
  requiresKey: string;
  systemPrompt: string;
  resetPrompt: string;
  configureProvider: string;
  analysis: string;
  noProvider: string;
  catalogAll: string;
  catalogVendors: string;
  catalogGateways: string;
  catalogLocal: string;
  catalogCloud: string;
  catalogAccounts: string;
  catalogAccountUnavailable: string;
  catalogManualEndpoint: string;
  catalogSearch: string;
  catalogCustomHint: string;
  catalogEmpty: string;
  catalogChange: string;
  catalogAuth: string;
  catalogNoAuth: string;
  catalogFetchModels: string;
  catalogFetchingModels: string;
  catalogPickModel: string;
  catalogNoModels: string;
  catalogRequired: string;
  catalogInvalidUrl: string;
  catalogKeyMissing: string;
  catalogEndpointKey: string;
  catalogSaveFailed: string;
};

export const zhCN: TranslatorText = {
  label: "AI 助手",
  title: "AI 助手",
  subtitle: "中英互译",
  settings: "AI 助手设置",
  closeLabel: "关闭 AI 助手窗口",
  credentialHint: "密钥只保存在本机 Windows 凭据管理器，每个服务分开保存",
  provider: "当前 LLM 供应商",
  providers: {
    deepseek: "DeepSeek",
    volcengine: "火山方舟",
    dashscope: "通义千问",
    moonshot: "Kimi",
    siliconflow: "硅基流动",
    openai: "OpenAI",
    custom: "自定义（OpenAI 兼容）",
    google: "Google 翻译（免密钥）",
    mymemory: "MyMemory（免密钥）",
  },
  keylessHint: "无需密钥，适合查单词和短句；Google 翻译在部分网络下无法访问，MyMemory 每天有免费额度，长文请用大模型服务",
  baseUrl: "接口地址",
  baseUrlHint: "OpenAI 兼容接口的地址，例如 https://example.com/v1；本机服务可用 http://localhost",
  model: "模型",
  modelDefault: (model) => `留空使用 ${model}`,
  modelRequired: "填写服务商提供的模型名称或接入点 ID",
  secret: "API 密钥",
  replaceSecret: "输入新密钥以替换",
  enterSecret: "输入 API 密钥",
  saveSecret: "保存密钥",
  deleteSecret: "删除已保存密钥",
  shortcut: "全局快捷键",
  pressShortcut: "请按下组合键…",
  shortcutHint: "点击输入框，再按新的组合键",
  direction: "翻译方向",
  auto: "自动识别",
  zhEn: "中文 → 英文",
  enZh: "英文 → 中文",
  chinese: "中文",
  english: "English",
  bilingual: "中英互译",
  source: "原文",
  placeholder: "输入文本，或按 Tab 粘贴最新复制内容",
  paste: "粘贴最新剪贴板内容",
  result: "译文",
  copy: "复制译文",
  copied: "已复制",
  clearSource: "清空原文和译文",
  loading: "正在翻译…",
  emptyResult: "译文会显示在这里",
  configureSecret: "配置翻译服务密钥",
  enterHint: "Enter 翻译 · Shift+Enter 换行",
  translate: "翻译",
  emptyClipboard: "剪贴板中没有可粘贴的文本。",
  panelPlaceholder: "输入要翻译的文字，Enter 翻译",
  emptySource: "请输入原文，或按 Tab 填入剪贴板内容。",
  tooLong: "单次最多翻译 5000 个字符。",
  clipboard: (text) => `剪贴板：${text}`,
  aiTitle: "AI 助手",
  inputLabel: "AI 消息",
  aiChat: "对话",
  promptCards: "快捷提问",
  translateCardHint: "翻译并说明关键取舍",
  explainCardHint: "把陌生概念讲清楚",
  translatePrompt: "请翻译下面的内容，并说明关键表达的取舍：\n",
  explainPrompt: "请用通俗但准确的语言解释这个概念，并给一个直观的例子：\n",
  newChat: "新对话",
  expandWindow: "在独立窗口展开",
  expandFailed: "无法打开独立窗口，请重试。",
  pinWindow: "窗口置顶",
  pinFailed: "无法更改窗口置顶状态，请重试。",
  copyFailed: "复制失败",
  history: "历史会话",
  historyEmpty: "还没有历史会话。",
  historyPrompts: "轮提问",
  historyDelete: (title) => `删除会话：${title}`,
  backToChat: "返回对话",
  thinking: "思考过程",
  toolCalls: "工具调用",
  webSearchTool: "网页搜索",
  toolStates: { queued: "等待搜索", running: "搜索中", success: "成功", error: "失败", cancelled: "已取消" },
  stopped: "已停止生成",
  historyUpdated: "对话已在另一窗口更新，本次使用最新记录。",
  historyBranched: "另一窗口已更新会话，本次回复另存为一条会话。",
  historySaveFailed: "无法更新本地会话历史。",
  chat: "问答",
  explain: "概念解释",
  ask: "提问",
  explainAction: "解释",
  send: "发送",
  stop: "停止生成",
  clearChat: "清空会话",
  answer: "回答",
  providersTitle: "LLM 供应商",
  providersHint: "这里的模型配置用于 AI 助手。密钥保存在 Windows 凭据管理器。",
  addProvider: "添加供应商",
  defaultLabel: "默认",
  preset: "预设",
  name: "名称",
  test: "测试连接",
  testing: "正在测试…",
  testOk: "连接成功",
  deleteProvider: "删除",
  edit: "编辑",
  save: "保存",
  cancel: "取消",
  savedKey: "已保存密钥",
  noKey: "未保存密钥",
  requiresKey: "需要 API 密钥",
  systemPrompt: "对话系统提示词",
  resetPrompt: "恢复默认",
  configureProvider: "配置 LLM 供应商",
  analysis: "AI 解析",
  noProvider: "还没有可用的 LLM 供应商，请先在设置中添加。",
  catalogAll: "全部",
  catalogVendors: "模型厂商",
  catalogGateways: "第三方平台",
  catalogLocal: "本地服务",
  catalogCloud: "云服务商",
  catalogAccounts: "账号登录",
  catalogAccountUnavailable: "小岛暂未接入账号登录",
  catalogManualEndpoint: "需填写此服务的 OpenAI 兼容地址",
  catalogSearch: "搜索供应商名称或网址",
  catalogCustomHint: "手动填写请求地址、认证方式和模型 ID",
  catalogEmpty: "没有匹配的供应商，试试其他关键词。",
  catalogChange: "更换预设",
  catalogAuth: "认证方式",
  catalogNoAuth: "无需认证",
  catalogFetchModels: "拉取模型",
  catalogFetchingModels: "正在拉取模型…",
  catalogPickModel: "选择模型",
  catalogNoModels: "接口返回的模型列表为空，可以手动填写模型 ID。",
  catalogRequired: "请填写供应商名称和模型 ID。",
  catalogInvalidUrl: "请输入 HTTPS 接口地址，本机服务可用 HTTP。地址中请勿填写凭据、查询参数或片段。",
  catalogKeyMissing: "请填写该供应商的 API Key。",
  catalogEndpointKey: "此配置已有 API Key。要更换请求地址，请先移除旧密钥，或新建一条供应商配置。",
  catalogSaveFailed: "无法保存供应商配置，请重试。",
};

export const en: TranslatorText = {
  label: "AI assistant",
  title: "AI assistant",
  subtitle: "Chinese / English",
  settings: "AI assistant settings",
  closeLabel: "Close AI assistant window",
  credentialHint: "Keys are stored only in Windows Credential Manager on this PC, one per service",
  provider: "Current LLM provider",
  providers: {
    deepseek: "DeepSeek",
    volcengine: "Volcano Ark",
    dashscope: "Qwen (DashScope)",
    moonshot: "Kimi",
    siliconflow: "SiliconFlow",
    openai: "OpenAI",
    custom: "Custom (OpenAI-compatible)",
    google: "Google Translate (no key)",
    mymemory: "MyMemory (no key)",
  },
  keylessHint: "No key needed; good for words and short sentences. Google Translate is blocked on some networks and MyMemory has a daily free allowance; use a language model for long text",
  baseUrl: "Base URL",
  baseUrlHint: "Address of an OpenAI-compatible API, such as https://example.com/v1; local services may use http://localhost",
  model: "Model",
  modelDefault: (model) => `Leave empty for ${model}`,
  modelRequired: "Model name or endpoint ID from the provider",
  secret: "API key",
  replaceSecret: "Enter a new key to replace it",
  enterSecret: "Enter your API key",
  saveSecret: "Save key",
  deleteSecret: "Delete saved key",
  shortcut: "Global shortcut",
  pressShortcut: "Press a key combination…",
  shortcutHint: "Click the field, then press a new key combination",
  direction: "Direction",
  auto: "Auto-detect",
  zhEn: "Chinese → English",
  enZh: "English → Chinese",
  chinese: "Chinese",
  english: "English",
  bilingual: "Chinese / English",
  source: "Source",
  placeholder: "Enter text, or press Tab to paste the latest clipboard text",
  paste: "Paste latest clipboard text",
  result: "Translation",
  copy: "Copy translation",
  copied: "Copied",
  clearSource: "Clear source and translation",
  loading: "Translating…",
  emptyResult: "Your translation will appear here",
  configureSecret: "Set up a translation service",
  enterHint: "Enter to translate · Shift+Enter for a new line",
  translate: "Translate",
  emptyClipboard: "The clipboard has no text to paste.",
  panelPlaceholder: "Type text to translate; Enter translates",
  emptySource: "Enter source text, or press Tab to paste from the clipboard.",
  tooLong: "Translate up to 5,000 characters at a time.",
  clipboard: (text) => `Clipboard: ${text}`,
  aiTitle: "AI assistant",
  inputLabel: "AI message",
  aiChat: "Chat",
  promptCards: "Quick prompts",
  translateCardHint: "Translate and explain key choices",
  explainCardHint: "Explain an unfamiliar concept",
  translatePrompt: "Translate the following and explain the key wording choices:\n",
  explainPrompt: "Explain this concept in plain, accurate language and give a concrete example:\n",
  newChat: "New conversation",
  expandWindow: "Expand into a separate window",
  expandFailed: "Could not open a separate window. Try again.",
  pinWindow: "Pin window on top",
  pinFailed: "Could not change the window pin. Try again.",
  copyFailed: "Could not copy",
  history: "Conversation history",
  historyEmpty: "No saved conversations yet.",
  historyPrompts: "questions",
  historyDelete: (title) => `Delete conversation: ${title}`,
  backToChat: "Back to chat",
  thinking: "Thinking",
  toolCalls: "Tool calls",
  webSearchTool: "Web search",
  toolStates: { queued: "Queued", running: "Searching", success: "Succeeded", error: "Failed", cancelled: "Cancelled" },
  stopped: "Generation stopped",
  historyUpdated: "This chat was updated in another window. Using the latest messages.",
  historyBranched: "This chat was updated in another window. Your reply was saved as a separate conversation.",
  historySaveFailed: "Could not update local chat history.",
  chat: "Chat",
  explain: "Explain",
  ask: "Ask",
  explainAction: "Explain",
  send: "Send",
  stop: "Stop generating",
  clearChat: "Clear conversation",
  answer: "Answer",
  providersTitle: "LLM providers",
  providersHint: "The AI Assistant uses this model configuration. Keys are stored in Windows Credential Manager.",
  addProvider: "Add provider",
  defaultLabel: "Default",
  preset: "Preset",
  name: "Name",
  test: "Test connection",
  testing: "Testing…",
  testOk: "Connected",
  deleteProvider: "Delete",
  edit: "Edit",
  save: "Save",
  cancel: "Cancel",
  savedKey: "Key saved",
  noKey: "No key saved",
  requiresKey: "Requires an API key",
  systemPrompt: "Chat system prompt",
  resetPrompt: "Restore default",
  configureProvider: "Set up an LLM provider",
  analysis: "AI notes",
  noProvider: "No LLM provider yet. Add one in Settings first.",
  catalogAll: "All",
  catalogVendors: "Model providers",
  catalogGateways: "Third-party platforms",
  catalogLocal: "Local services",
  catalogCloud: "Cloud providers",
  catalogAccounts: "Account sign-in",
  catalogAccountUnavailable: "Account sign-in unavailable in Island",
  catalogManualEndpoint: "Enter an OpenAI-compatible endpoint for this service",
  catalogSearch: "Search by provider name or domain",
  catalogCustomHint: "Enter the endpoint, authentication and model ID",
  catalogEmpty: "No matching providers. Try a different search.",
  catalogChange: "Change preset",
  catalogAuth: "Authentication",
  catalogNoAuth: "No authentication",
  catalogFetchModels: "Fetch models",
  catalogFetchingModels: "Fetching models…",
  catalogPickModel: "Choose a model",
  catalogNoModels: "The endpoint returned no models. You can enter a model ID manually.",
  catalogRequired: "Enter a provider name and model ID.",
  catalogInvalidUrl: "Use an HTTPS endpoint, or HTTP for a local service. Leave out credentials, query parameters and fragments.",
  catalogKeyMissing: "Enter an API key for this provider.",
  catalogEndpointKey: "This configuration has a saved API key. Remove it before changing the endpoint, or add a separate provider.",
  catalogSaveFailed: "Could not save the provider configuration. Try again.",
};
