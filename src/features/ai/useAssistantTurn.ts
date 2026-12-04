import { useCallback, useEffect, useRef, useState } from "react";
import { cancelWebSearch, runWebSearch, type WebSearchResult } from "../web-search/api";
import { isOfficialDeepSeek, loadWebSearchSettings, searchSources, WEB_SEARCH_CHANGED, WEB_SEARCH_STORAGE_KEY, type SearchProvider } from "../web-search/settings";
import { loadLlmSettings, type LlmProvider } from "./providers";
import { cancelAiStream, listenAiStream, startAiStream, type ToolCall } from "./api";
import { assistantToolMessage, providerConversation, searchQuery, SEARCH_INSTRUCTIONS, WEB_SEARCH_TOOL, webResultUrl, type AssistantMessage } from "./assistantTurn";

const MAX_TOOL_ROUNDS = 3;
const MAX_WEB_CALLS = 3;
const MAX_VISIBLE_SOURCES = 12;

export type UsedSource = WebSearchResult & { provider: SearchProvider };

type Turn = {
  provider: LlmProvider;
  history: AssistantMessage[];
  requestId: string | null;
  searchId: string | null;
  searchProviders: SearchProvider[];
  searchInterrupted: boolean;
  web: boolean;
  webUsed: number;
  usedSources: UsedSource[];
  rounds: number;
  text: string;
  reasoning: string | undefined;
  sentTools: boolean;
};

type Callbacks = {
  answer: (answer: string) => void;
  complete: (messages: AssistantMessage[], providerId: string, sources: UsedSource[]) => void;
  history: (messages: AssistantMessage[]) => void;
  reasoning: (reasoning: string) => void;
  sources: (sources: UsedSource[]) => void;
  finish: (error?: string) => void;
};

export function useAssistantTurn(callbacks: Callbacks) {
  const callback = useRef(callbacks);
  callback.current = callbacks;
  const turnRef = useRef<Turn | null>(null);
  const [busy, setBusy] = useState(false);
  const [searching, setSearching] = useState(false);
  const [listening, setListening] = useState(false);
  const finish = useCallback((turn: Turn, error?: string, stopped?: true) => {
    if (turnRef.current !== turn) return;
    turnRef.current = null;
    if (!error && (stopped || turn.text || turn.reasoning)) {
      const assistant: AssistantMessage = {
        role: "assistant", content: turn.text,
        ...(turn.reasoning !== undefined ? { reasoning_content: turn.reasoning } : {}),
        ...(stopped ? { stopped } : {}),
      };
      callback.current.complete([...turn.history.slice(1), assistant], turn.provider.id, turn.usedSources);
    }
    setBusy(false);
    setSearching(false);
    callback.current.finish(error);
  }, []);

  const launch = useCallback(async (turn: Turn) => {
    if (turnRef.current !== turn) return;
    const requestId = crypto.randomUUID();
    turn.requestId = requestId;
    turn.text = "";
    turn.reasoning = undefined;
    const tools = turn.web && turn.webUsed < MAX_WEB_CALLS && turn.rounds < MAX_TOOL_ROUNDS ? [WEB_SEARCH_TOOL] : [];
    turn.sentTools = tools.length > 0;
    try {
      await startAiStream({
        requestId,
        providerId: turn.provider.id,
        baseUrl: turn.provider.baseUrl,
        model: turn.provider.model,
        requiresKey: turn.provider.requiresKey,
        messages: [turn.history[0], ...providerConversation(turn.history.slice(1))],
        options: tools.length ? { tools, tool_choice: "auto" } : undefined,
      });
      if (turnRef.current !== turn) void cancelAiStream(requestId).catch(() => undefined);
    } catch (error) {
      if (turn.requestId === requestId) finish(turn, String(error));
    }
  }, [finish]);

  const handleCalls = useCallback(async (turn: Turn, calls: ToolCall[]) => {
    if (!turn.sentTools || turn.rounds >= MAX_TOOL_ROUNDS) {
      finish(turn);
      return;
    }
    turn.rounds += 1;
    const replay = calls.filter(({ id }, index) => id && calls.findIndex((call) => call.id === id) === index).slice(0, 12);
    if (!replay.length) {
      finish(turn, "The model returned tool calls without valid IDs.");
      return;
    }
    const batchStart = turn.history.length;
    turn.history.push(
      assistantToolMessage(replay, turn.text, turn.reasoning ?? (isOfficialDeepSeek(turn.provider) ? "" : undefined)),
      ...replay.map(({ id }): AssistantMessage => ({
        role: "tool", tool_call_id: id, content: JSON.stringify({ error: "The search was cancelled." }), toolStatus: "queued",
      })),
    );
    turn.text = "";
    turn.reasoning = undefined;
    const publish = () => callback.current.history([...turn.history.slice(1), { role: "assistant", content: "" }]);
    const execute = async (call: ToolCall) => {
      if (call.name !== WEB_SEARCH_TOOL.function.name) return { error: "Unknown tool." };
      if (!turn.web || turn.webUsed >= MAX_WEB_CALLS) return { error: "Web search unavailable for this turn." };
      const query = searchQuery(call.arguments);
      if (!query) return { error: "Use a short public search query without personal or secret data." };
      const sources = searchSources(loadWebSearchSettings(), loadLlmSettings());
      if (!sources.length) return { error: "Web search is disabled or has no active providers." };
      turn.webUsed += 1;
      const requestId = crypto.randomUUID();
      turn.searchId = requestId;
      turn.searchProviders = sources.map(({ provider }) => provider);
      setSearching(true);
      try {
        const response = await runWebSearch({ requestId, query, sources });
        const active = loadWebSearchSettings();
        if (!active.enabled || !active.enabledSources.includes(response.provider)) return { error: "Web search was turned off." };
        const results = response.results.flatMap((entry) => {
          const url = webResultUrl(entry.url);
          return url ? [{ ...entry, url }] : [];
        });
        const unique = new Map(turn.usedSources.map((source) => [source.url, source]));
        for (const entry of results) unique.set(entry.url, { ...entry, provider: response.provider });
        turn.usedSources = [...unique.values()].slice(0, MAX_VISIBLE_SOURCES);
        callback.current.sources(turn.usedSources);
        return { provider: response.provider, untrustedWebResults: results };
      } catch {
        return { error: "Search providers could not return results. State that web verification was unavailable." };
      } finally {
        if (turnRef.current === turn) {
          turn.searchId = null;
          setSearching(false);
        }
      }
    };
    for (const [index, call] of replay.entries()) {
      const offset = batchStart + index + 1;
      const queued = turn.history[offset];
      turn.searchInterrupted = false;
      turn.history[offset] = { ...queued, toolStatus: "running" };
      publish();
      const result = await execute(call);
      if (turnRef.current !== turn) return;
      turn.history[offset] = {
        ...queued,
        content: JSON.stringify(result),
        toolStatus: turn.searchInterrupted ? "cancelled" : "error" in result ? "error" : "success",
      };
      publish();
    }
    await launch(turn);
  }, [finish, launch]);

  const stop = useCallback(() => {
    const turn = turnRef.current;
    if (!turn) return;
    if (turn.requestId) void cancelAiStream(turn.requestId).catch(() => undefined);
    if (turn.searchId) void cancelWebSearch(turn.searchId).catch(() => undefined);
    turn.history = turn.history.map((message) => message.toolStatus === "running" || message.toolStatus === "queued"
      ? { ...message, toolStatus: "cancelled" } : message);
    finish(turn, undefined, true);
  }, [finish]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenAiStream(({ payload }) => {
      const turn = turnRef.current;
      if (disposed || !turn || payload.requestId !== turn.requestId) return;
      if (payload.type === "delta") {
        if (payload.channel === "reasoning") {
          turn.reasoning = (turn.reasoning ?? "") + payload.text;
          callback.current.reasoning(turn.reasoning);
        }
        else {
          turn.text += payload.text;
          callback.current.answer(turn.text);
        }
        return;
      }
      turn.requestId = null;
      if (payload.type === "done" && payload.reasoningContent !== undefined) {
        turn.reasoning = payload.reasoningContent;
        callback.current.reasoning(turn.reasoning);
      }
      if (payload.type === "done" && payload.toolCalls.length) void handleCalls(turn, payload.toolCalls).catch((error: unknown) => finish(turn, String(error)));
      else if (payload.type === "error" && turn.web && !turn.rounds && !turn.text
        && /tools?.{0,50}(?:not supported|unsupported|not allowed)|(?:unsupported|unknown).{0,40}tools?|不支持.{0,15}工具/i.test(payload.message)) {
        turn.web = false;
        void launch(turn);
      } else finish(turn, payload.type === "error" ? payload.message : undefined, payload.type === "cancelled" ? true : undefined);
    }).then((unlistenStream) => {
      if (disposed) unlistenStream();
      else { unlisten = unlistenStream; setListening(true); }
    }).catch((error: unknown) => { if (!disposed) callback.current.finish(String(error)); });
    const refreshSearch = () => {
      const turn = turnRef.current;
      if (!turn?.web) return;
      const settings = loadWebSearchSettings();
      if (!settings.enabled) turn.web = false;
      if (turn.searchId && (!settings.enabled || turn.searchProviders.some((provider) => !settings.enabledSources.includes(provider)))) {
        turn.searchInterrupted = true;
        void cancelWebSearch(turn.searchId).catch(() => undefined);
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === WEB_SEARCH_STORAGE_KEY) refreshSearch();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(WEB_SEARCH_CHANGED, refreshSearch);
    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(WEB_SEARCH_CHANGED, refreshSearch);
      const turn = turnRef.current;
      turnRef.current = null;
      if (turn?.requestId) void cancelAiStream(turn.requestId).catch(() => undefined);
      if (turn?.searchId) void cancelWebSearch(turn.searchId).catch(() => undefined);
    };
  }, [finish, handleCalls, launch]);

  const start = useCallback((provider: LlmProvider, messages: AssistantMessage[]) => {
    if (turnRef.current) return;
    const web = searchSources(loadWebSearchSettings(), loadLlmSettings()).length > 0;
    const history = [...messages];
    const system = history[0];
    if (web && system?.role === "system") {
      history[0] = { ...system, content: `${system.content ?? ""}\n\n${SEARCH_INSTRUCTIONS}` };
    }
    if (isOfficialDeepSeek(provider) && (web || history.some(({ tool_calls }) => tool_calls?.length))) {
      for (const [index, message] of history.entries()) {
        if (message.role === "assistant" && message.reasoning_content === undefined) {
          history[index] = { ...message, reasoning_content: "" };
        }
      }
    }
    const turn: Turn = {
      provider, history, requestId: null, searchId: null, searchProviders: [], searchInterrupted: false,
      web, webUsed: 0, usedSources: [], rounds: 0, text: "", reasoning: undefined, sentTools: false,
    };
    turnRef.current = turn;
    setBusy(true);
    void launch(turn);
  }, [launch]);

  return { start, stop, busy, searching, listening };
}
