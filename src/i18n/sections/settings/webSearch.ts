export type SettingsWebSearchText = {
  permission: string;
  permissionHint: string;
  privacyHint: string;
  priority: string;
  priorityHint: string;
  searching: string;
  sources: string;
  sourceToggle: (provider: string) => string;
  moveUp: (provider: string) => string;
  moveDown: (provider: string) => string;
  credential: string;
  savedKey: string;
  missingKey: string;
  checkingKey: string;
  keyStatusUnavailable: string;
  linkedKeyMissing: string;
  separateKey: string;
  autoKey: string;
  llmKey: (name: string) => string;
  missingProfile: string;
  removeKey: string;
  test: string;
  testing: string;
  testSuccess: (count: number) => string;
  testFailure: string;
  credentialFailure: string;
  saveFailure: string;
  composerOn: string;
  composerOff: string;
  composerSetup: string;
  openSearchSettings: string;
  openLlmSettings: string;
  setupHint: string;
};

export const zhCN: SettingsWebSearchText = {
  permission: "允许 AI 按需搜索网页",
  permissionHint: "在问答、翻译、概念解释和 AI 管家中使用已启用的搜索源。",
  privacyHint: "搜索时会把查询词发送给所用的搜索服务。测试连接会发出一次示例查询。",
  priority: "搜索源与优先级",
  priorityHint: "从上到下尝试已开启的来源。遇到超时、错误或没有结果时，继续尝试下一个。",
  searching: "正在搜索网页…",
  sources: "搜索来源",
  sourceToggle: (name) => `启用 ${name}`,
  moveUp: (name) => `提高 ${name} 的优先级`,
  moveDown: (name) => `降低 ${name} 的优先级`,
  credential: "凭据来源",
  savedKey: "密钥已就绪",
  missingKey: "待配置密钥",
  checkingKey: "正在检查密钥…",
  keyStatusUnavailable: "无法读取密钥状态",
  linkedKeyMissing: "请在 LLM 供应商设置中为这个配置保存 API Key。",
  separateKey: "单独配置 API Key",
  autoKey: "自动选择 DeepSeek 密钥",
  llmKey: (name) => `复用 LLM 配置 · ${name}`,
  missingProfile: "所选 LLM 配置不可用",
  removeKey: "移除密钥",
  test: "测试连接",
  testing: "正在测试…",
  testSuccess: (count) => `连接成功 · 返回 ${count} 条结果`,
  testFailure: "搜索测试失败。请检查密钥和服务状态。",
  credentialFailure: "无法更新密钥，请重试。",
  saveFailure: "无法保存搜索设置，请重试。",
  composerOn: "联网搜索已开启",
  composerOff: "联网搜索已关闭",
  composerSetup: "联网搜索待配置",
  openSearchSettings: "打开网页搜索 API 设置",
  openLlmSettings: "前往 LLM 供应商",
  setupHint: "DeepSeek 可复用 LLM 供应商中保存的官方 API Key，也可单独填入官方 Key。Tavily、Brave Search 和 Firecrawl 各自在对应来源内填写 API Key。保存后测试连接，再启用至少一个来源和上方总开关。",
};

export const en: SettingsWebSearchText = {
  permission: "Allow AI to search the web",
  permissionHint: "Use enabled search providers in chat, translation, explanations and AI Butler.",
  privacyHint: "Search queries are sent to the selected service. A connection test sends one sample query.",
  priority: "Search providers & priority",
  priorityHint: "Try enabled providers from top to bottom. Continue on a timeout, an error or an empty result.",
  searching: "Searching the web…",
  sources: "Web sources",
  sourceToggle: (name) => `Enable ${name}`,
  moveUp: (name) => `Raise ${name} priority`,
  moveDown: (name) => `Lower ${name} priority`,
  credential: "Credential source",
  savedKey: "API key ready",
  missingKey: "API key required",
  checkingKey: "Checking API key…",
  keyStatusUnavailable: "Unable to check the API key",
  linkedKeyMissing: "Save an API key for this configuration in LLM provider settings.",
  separateKey: "Use a separate API key",
  autoKey: "Choose a DeepSeek key automatically",
  llmKey: (name) => `Reuse LLM credentials · ${name}`,
  missingProfile: "Selected LLM provider is unavailable",
  removeKey: "Remove API key",
  test: "Test connection",
  testing: "Testing…",
  testSuccess: (count) => `Connected · ${count} ${count === 1 ? "result" : "results"}`,
  testFailure: "Search test failed. Check the API key and the service status.",
  credentialFailure: "Could not update the API key. Try again.",
  saveFailure: "Could not save search settings. Try again.",
  composerOn: "Web search on",
  composerOff: "Web search off",
  composerSetup: "Set up web search",
  openSearchSettings: "Open web search API settings",
  openLlmSettings: "Open LLM providers",
  setupHint: "DeepSeek can reuse an official key saved in LLM providers or use a separate official key. Enter Tavily, Brave Search and Firecrawl API keys in their own rows. Save and test the key, then enable a provider and the main switch.",
};

export const es: SettingsWebSearchText = {
  permission: "Permitir que la IA busque en la web",
  permissionHint: "Usa los servicios activos en el chat, las traducciones, las explicaciones y el asistente de IA.",
  privacyHint: "Las consultas se envían al servicio elegido. La prueba de conexión envía una consulta de ejemplo.",
  priority: "Servicios de búsqueda y prioridad",
  priorityHint: "Prueba los servicios activos de arriba abajo y continúa si hay un error, un tiempo de espera agotado o ningún resultado.",
  searching: "Buscando en la web…",
  sources: "Fuentes web",
  sourceToggle: (name) => `Activar ${name}`,
  moveUp: (name) => `Subir la prioridad de ${name}`,
  moveDown: (name) => `Bajar la prioridad de ${name}`,
  credential: "Origen de las credenciales",
  savedKey: "Clave de API lista",
  missingKey: "Falta una clave de API",
  checkingKey: "Comprobando la clave…",
  keyStatusUnavailable: "No se pudo comprobar la clave",
  linkedKeyMissing: "Guarda una clave de API para esta configuración en los ajustes de proveedores de LLM.",
  separateKey: "Usar una clave de API propia",
  autoKey: "Elegir automáticamente la clave de DeepSeek",
  llmKey: (name) => `Usar las credenciales de LLM · ${name}`,
  missingProfile: "El proveedor de LLM elegido no está disponible",
  removeKey: "Eliminar clave de API",
  test: "Probar conexión",
  testing: "Probando…",
  testSuccess: (count) => `Conectado · ${count} ${count === 1 ? "resultado" : "resultados"}`,
  testFailure: "La prueba falló. Revisa la clave de API y el estado del servicio.",
  credentialFailure: "No se pudo actualizar la clave. Inténtalo de nuevo.",
  saveFailure: "No se pudo guardar la configuración. Inténtalo de nuevo.",
  composerOn: "Búsqueda web activa",
  composerOff: "Búsqueda web desactivada",
  composerSetup: "Configurar búsqueda web",
  openSearchSettings: "Abrir ajustes de la API de búsqueda",
  openLlmSettings: "Abrir proveedores de LLM",
  setupHint: "DeepSeek puede reutilizar una clave oficial guardada en proveedores de LLM o usar una propia. Introduce las claves de Tavily, Brave Search y Firecrawl en sus filas. Guarda y verifica la clave, y activa un servicio y el interruptor principal.",
};

export const ja: SettingsWebSearchText = {
  permission: "AI にウェブ検索を許可する",
  permissionHint: "チャット、翻訳、解説、AI アシスタントで有効な検索サービスを使用します。",
  privacyHint: "検索語は選択したサービスに送信されます。接続テストではサンプルの検索語を 1 件送信します。",
  priority: "検索サービスと優先順位",
  priorityHint: "有効なサービスを上から順に試します。タイムアウト、エラー、結果なしの場合は次のサービスに進みます。",
  searching: "ウェブを検索中…",
  sources: "ウェブの出典",
  sourceToggle: (name) => `${name} を有効にする`,
  moveUp: (name) => `${name} の優先順位を上げる`,
  moveDown: (name) => `${name} の優先順位を下げる`,
  credential: "認証情報の取得元",
  savedKey: "API キー設定済み",
  missingKey: "API キー未設定",
  checkingKey: "API キーを確認中…",
  keyStatusUnavailable: "API キーを確認できません",
  linkedKeyMissing: "LLM プロバイダーの設定で、この構成の API キーを保存してください。",
  separateKey: "個別の API キーを使う",
  autoKey: "DeepSeek キーを自動選択",
  llmKey: (name) => `LLM の認証情報を使う · ${name}`,
  missingProfile: "選択した LLM プロバイダーを利用できません",
  removeKey: "API キーを削除",
  test: "接続をテスト",
  testing: "テスト中…",
  testSuccess: (count) => `接続成功 · ${count} 件`,
  testFailure: "検索テストに失敗しました。API キーとサービスの状態を確認してください。",
  credentialFailure: "API キーを更新できませんでした。再試行してください。",
  saveFailure: "検索設定を保存できませんでした。再試行してください。",
  composerOn: "ウェブ検索オン",
  composerOff: "ウェブ検索オフ",
  composerSetup: "ウェブ検索の設定が必要",
  openSearchSettings: "ウェブ検索 API の設定を開く",
  openLlmSettings: "LLM プロバイダーを開く",
  setupHint: "DeepSeek は LLM プロバイダーで保存した公式キーを再利用するか、別の公式キーを使えます。Tavily、Brave Search、Firecrawl は各項目にキーを入力します。保存して接続をテストし、検索元と全体スイッチを有効にしてください。",
};

export const ko: SettingsWebSearchText = {
  permission: "AI 웹 검색 허용",
  permissionHint: "채팅, 번역, 개념 설명 및 AI 비서에서 활성화된 검색 서비스를 사용합니다.",
  privacyHint: "검색어가 선택한 서비스로 전송됩니다. 연결 테스트는 예시 검색어를 한 번 전송합니다.",
  priority: "검색 서비스 및 우선순위",
  priorityHint: "활성화된 서비스를 위에서부터 시도합니다. 시간 초과, 오류 또는 빈 결과가 발생하면 다음 서비스로 넘어갑니다.",
  searching: "웹 검색 중…",
  sources: "웹 출처",
  sourceToggle: (name) => `${name} 활성화`,
  moveUp: (name) => `${name} 우선순위 올리기`,
  moveDown: (name) => `${name} 우선순위 내리기`,
  credential: "인증 정보 출처",
  savedKey: "API 키 준비됨",
  missingKey: "API 키 필요",
  checkingKey: "API 키 확인 중…",
  keyStatusUnavailable: "API 키를 확인할 수 없습니다",
  linkedKeyMissing: "LLM 공급자 설정에서 이 구성의 API 키를 저장하세요.",
  separateKey: "별도의 API 키 사용",
  autoKey: "DeepSeek 키 자동 선택",
  llmKey: (name) => `LLM 인증 정보 재사용 · ${name}`,
  missingProfile: "선택한 LLM 공급자를 사용할 수 없습니다",
  removeKey: "API 키 삭제",
  test: "연결 테스트",
  testing: "테스트 중…",
  testSuccess: (count) => `연결 성공 · 결과 ${count}개`,
  testFailure: "검색 테스트에 실패했습니다. API 키와 서비스 상태를 확인하세요.",
  credentialFailure: "API 키를 업데이트할 수 없습니다. 다시 시도해 주세요.",
  saveFailure: "검색 설정을 저장할 수 없습니다. 다시 시도해 주세요.",
  composerOn: "웹 검색 켜짐",
  composerOff: "웹 검색 꺼짐",
  composerSetup: "웹 검색 설정 필요",
  openSearchSettings: "웹 검색 API 설정 열기",
  openLlmSettings: "LLM 공급자 열기",
  setupHint: "DeepSeek는 LLM 공급자에 저장한 공식 키를 재사용하거나 별도 공식 키를 쓸 수 있습니다. Tavily, Brave Search, Firecrawl의 API 키는 각 항목에 입력하세요. 저장하고 연결을 테스트한 뒤 검색 공급자와 전체 스위치를 켜세요.",
};
