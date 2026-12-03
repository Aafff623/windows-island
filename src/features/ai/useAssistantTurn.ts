import { useCallback, useEffect, useRef, useState } from "react";
import { cancelWebSearch, runWebSearch, type WebSearchResult } from "../web-search/api";
import { isOfficialDeepSeek, loadWebSearchSettings, searchSources, WEB_SEARCH_CHANGED, WEB_SEARCH_STORAGE_KEY, type SearchProvider } from "../web-search/settings";
import { loadLlmSettings, type LlmProvider } from "./providers";
import { executeTodoTool, TODO_TOOLS } from "../todos/assistantTools";
import { cancelAiStream, listenAiStream, startAiStream, type ChatMessage, type ToolCall } from "./api";
import { assistantToolMessage, searchQuery, toolInstructions, WEB_SEARCH_TOOL, webResultUrl } from "./assistantTurn";
import type { AiModeId } from "./modes";

const MAX_TOOL_ROUNDS = 3;
const MAX_WEB_CALLS = 3;
const MAX_VISIBLE_SOURCES = 12;

export type UsedSource = WebSearchResult & { provider: SearchProvider };

type Turn = {
  mode: AiModeId;
  provider: LlmProvider;
  history: ChatMessage[];
  requestId: string | null;
  searchId: string | null;
  searchProviders: SearchProvider[];
  web: boolean;
  webUsed: number;
  lane: "web" | "local" | null;
  rounds: number;
  text: string;
  reasoning: string | undefined;
  sentTools: boolean;
};

type Callbacks = {
  answer: (mode: AiModeId, answer: string) => void;
  complete: (mode: AiModeId, messages: ChatMessage[]) => void;
  history: (mode: AiModeId, messages: ChatMessage[]) => void;
  reasoning: (mode: AiModeId, reasoning: string) => void;
  tools: (mode: AiModeId, names: string[]) => void;
  sources: (mode: AiModeId, sources: UsedSource[]) => void;
  finish: (mode: AiModeId, error?: string) => void;
};

export function useAssistantTurn(callbacks: Callbacks) {
  const callback = useRef(callbacks);
  callback.current = callbacks;
  const turnRef = useRef<Turn | null>(null);
  const transcripts = useRef<Partial<Record<AiModeId, { provider: string; visible: ChatMessage[]; messages: ChatMessage[]; lane: Turn["lane"] }>>>({});
  const [busy, setBusy] = useState(false);
  const [searching, setSearching] = useState(false);
  const [listening, setListening] = useState(false);
  const fail = useCallback((turn: Turn, error?: string) => {
    if (turnRef.current !== turn) return;
    if (!error && (turn.text || turn.reasoning) && (turn.mode === "chat" || turn.mode === "butler")) {
      const assistant: ChatMessage = {
        role: "assistant", content: turn.text,
        ...(turn.reasoning !== undefined ? { reasoning_content: turn.reasoning } : {}),
      };
      const messages = [...turn.history.slice(1), assistant];
      callback.current.complete(turn.mode, messages);
      const visible = messages.filter(({ role, content }) =>
        role === "user" || (role === "assistant" && content));
      transcripts.current[turn.mode] = {
        provider: providerSignature(turn.provider), visible, messages, lane: turn.lane,
      };
    }
    turnRef.current = null;
    setBusy(false);
    setSearching(false);
    callback.current.finish(turn.mode, error);
  }, []);

  const launch = useCallback(async (turn: Turn) => {
    if (turnRef.current !== turn) return;
    const requestId = crypto.randomUUID();
    turn.requestId = requestId;
    turn.text = "";
    turn.reasoning = undefined;
    const tools = turn.rounds < MAX_TOOL_ROUNDS ? [
      ...(turn.mode === "butler" && turn.lane !== "web" ? TODO_TOOLS : []),
      ...(turn.web && turn.lane !== "local" && turn.webUsed < MAX_WEB_CALLS ? [WEB_SEARCH_TOOL] : []),
    ] : [];
    turn.sentTools = tools.length > 0;
    try {
      await startAiStream({
        requestId,
        providerId: turn.provider.id,
        baseUrl: turn.provider.baseUrl,
        model: turn.provider.model,
        requiresKey: turn.provider.requiresKey,
        messages: turn.history,
        options: tools.length ? { tools, tool_choice: "auto" } : undefined,
      });
      if (turnRef.current !== turn) void cancelAiStream(requestId).catch(() => undefined);
    } catch (error) {
      if (turn.requestId === requestId) fail(turn, String(error));
    }
  }, [fail]);

  const handleCalls = useCallback(async (turn: Turn, calls: ToolCall[]) => {
    if (!turn.sentTools || turn.rounds >= MAX_TOOL_ROUNDS) {
      fail(turn);
      return;
    }
    turn.rounds += 1;
    const usedSources: UsedSource[] = [];
    const replay = calls.slice(0, 12);
    callback.current.tools(turn.mode, replay.map(({ name }) => name));
    if (turn.lane === null && turn.mode === "butler") {
      turn.lane = replay.some(({ name }) => name === WEB_SEARCH_TOOL.function.name) ? "web" : "local";
    }
    const execute = async (call: ToolCall): Promise<unknown> => {
      if (call.name !== WEB_SEARCH_TOOL.function.name) {
        return turn.mode === "butler" && turn.lane === "local"
          ? executeTodoTool(call.name, call.arguments) : { error: "Local tools are unavailable after web search." };
      }
      if (!turn.web || turn.lane === "local" || turn.webUsed >= MAX_WEB_CALLS) return { error: "Web search unavailable for this turn." };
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
        usedSources.push(...results.map((entry) => ({ ...entry, provider: response.provider })));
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
    const results: ChatMessage[] = [];
    for (const call of replay) {
      if (turnRef.current !== turn) return;
      results.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(await execute(call)) });
    }
    if (turnRef.current !== turn) return;
    if (usedSources.length) callback.current.sources(turn.mode, usedSources.slice(0, MAX_VISIBLE_SOURCES));
    turn.history.push(assistantToolMessage(replay, turn.text, turn.reasoning ?? (isOfficialDeepSeek(turn.provider) ? "" : undefined)), ...results);
    callback.current.history(turn.mode, [...turn.history.slice(1), { role: "assistant", content: "" }]);
    await launch(turn);
  }, [fail, launch]);

  const stop = useCallback(() => {
    const turn = turnRef.current;
    turnRef.current = null;
    if (turn?.requestId) void cancelAiStream(turn.requestId).catch(() => undefined);
    if (turn?.searchId) void cancelWebSearch(turn.searchId).catch(() => undefined);
    setBusy(false);
    setSearching(false);
  }, []);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenAiStream(({ payload }) => {
      const turn = turnRef.current;
      if (disposed || !turn || payload.requestId !== turn.requestId) return;
      if (payload.type === "delta") {
        if (payload.channel === "reasoning") {
          turn.reasoning = (turn.reasoning ?? "") + payload.text;
          callback.current.reasoning(turn.mode, turn.reasoning);
        }
        else {
          turn.text += payload.text;
          callback.current.answer(turn.mode, turn.text);
        }
        return;
      }
      turn.requestId = null;
      if (payload.type === "done" && payload.reasoningContent !== undefined) {
        turn.reasoning = payload.reasoningContent;
        callback.current.reasoning(turn.mode, turn.reasoning);
      }
      if (payload.type === "done" && payload.toolCalls.length) void handleCalls(turn, payload.toolCalls).catch((error: unknown) => fail(turn, String(error)));
      else if (payload.type === "error" && turn.web && turn.mode !== "butler" && !turn.rounds && !turn.text
        && /tools?.{0,50}(?:not supported|unsupported|not allowed)|(?:unsupported|unknown).{0,40}tools?|不支持.{0,15}工具/i.test(payload.message)) {
        turn.web = false;
        void launch(turn);
      } else fail(turn, payload.type === "error" ? payload.message : undefined);
    }).then((unlistenStream) => {
      if (disposed) unlistenStream();
      else { unlisten = unlistenStream; setListening(true); }
    }).catch((error: unknown) => { if (!disposed) callback.current.finish("translate", String(error)); });
    const refreshSearch = () => {
      const turn = turnRef.current;
      if (!turn?.web) return;
      const settings = loadWebSearchSettings();
      if (!settings.enabled) turn.web = false;
      if (turn.searchId && (!settings.enabled || turn.searchProviders.some((provider) => !settings.enabledSources.includes(provider)))) {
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
  }, [fail, handleCalls, launch]);

  const start = useCallback((mode: AiModeId, provider: LlmProvider, messages: ChatMessage[]) => {
    if (turnRef.current) return;
    const web = searchSources(loadWebSearchSettings(), loadLlmSettings()).length > 0;
    const history = [...messages];
    const system = history[0];
    if (web && system?.role === "system") {
      history[0] = { ...system, content: `${system.content ?? ""}\n\n${toolInstructions(mode)}` };
    }
    const previous = transcripts.current[mode];
    if (previous && previous.provider === providerSignature(provider) && JSON.stringify(previous.visible.map(visibleText)) === JSON.stringify(history.slice(1, -1).map(visibleText))) {
      const reusable = mode === "chat" ? web : !web || previous.lane === "web";
      history.splice(1, history.length - 2, ...(reusable ? previous.messages : previous.visible));
    }
    if (isOfficialDeepSeek(provider) && (web || mode === "butler")) {
      for (const [index, message] of history.entries()) {
        if (message.role === "assistant" && message.reasoning_content === undefined) {
          history[index] = { ...message, reasoning_content: "" };
        }
      }
    }
    const turn: Turn = {
      mode, provider, history, requestId: null, searchId: null, searchProviders: [],
      web, webUsed: 0, lane: null, rounds: 0, text: "", reasoning: undefined, sentTools: false,
    };
    turnRef.current = turn;
    setBusy(true);
    void launch(turn);
  }, [launch]);

  const clearTranscript = useCallback((mode: AiModeId) => { delete transcripts.current[mode]; }, []);
  return { start, stop, clearTranscript, busy, searching, listening };
}

function providerSignature(provider: LlmProvider) {
  return JSON.stringify([provider.id, provider.baseUrl, provider.model]);
}

function visibleText({ role, content }: ChatMessage) {
  return [role, content];
}
