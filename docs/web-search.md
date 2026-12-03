# 网页搜索 API

在「设置 → 网页搜索 API」开启总开关。搜索源独立于模型，可以在 DeepSeek 或任何支持工具调用的小岛模型中使用。依次启用所需来源并用箭头设置顺序。连接测试只向当前来源发送一次示例查询。

| 搜索源 | 认证和文档 |
| --- | --- |
| DeepSeek | 自动使用官方模型配置的密钥，或选择指定的官方配置、单独的搜索 Key。[Search API](https://api-docs.deepseek.com/zh-cn/api/search/) |
| Tavily | 单独的 Tavily API Key。[Search API](https://docs.tavily.com/documentation/api-reference/endpoint/search) |
| Brave Search | 单独的 Brave Search API Key。[Web Search API](https://api-dashboard.search.brave.com/app/documentation/web-search/get-started) |
| Firecrawl | 单独的 Firecrawl API Key。[Search API](https://docs.firecrawl.dev/api-reference/endpoint/search) |

Agent 根据任务决定是否搜索。查询词会发送给实际调用的搜索源。翻译时适合搜索陌生的公开术语；回答下方可以展开模型查阅过的来源。超时、失败或无结果时尝试下一来源。停止本轮或关闭总开关会取消进行中的搜索。

四种模式共用只读搜索工具。AI 管家的本地待办和笔记工具与搜索工具在一轮中分开执行。小岛把网页标题与摘要交给模型作为证据。搜索源密钥保存在 Windows 凭据管理器。
