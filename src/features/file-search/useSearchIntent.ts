import { useEffect, useRef, useState } from "react";
import { cancelAiStream, listenAiStream, startAiStream } from "../ai/api";
import { loadLlmSettings, providerFor } from "../ai/providers";
import { compileSearchIntent } from "./query";

const PROMPT = `Translate the user request into a single JSON object for local file search. Return only JSON.
Optional fields: terms (up to 6 plain filename fragments, letters, digits, spaces, underscores, periods and hyphens);
extensions (up to 8, bare alphanumeric suffixes); modified (today, yesterday, thisweek, lastweek, thismonth, lastmonth);
minSize and maxSize (positive integer with optional kb, mb, gb or tb suffix).
Omit unsupported criteria. Do not invent criteria. Return {} if none can be represented.`;

export function useSearchIntent(onQuery: (query: string) => void, onError: (reason: string) => void) {
  const [working, setWorking] = useState(false);
  const request = useRef<{ id: string; stop: () => void } | null>(null);
  useEffect(() => () => request.current?.stop(), []);

  async function convert(raw: string) {
    const provider = providerFor(loadLlmSettings());
    if (!provider?.model) { onError("modelMissing"); return; }
    const text = raw.trim();
    if (!text || text.length > 500) { onError("invalidIntent"); return; }
    request.current?.stop();
    const id = crypto.randomUUID();
    let output = "";
    let unlisten: (() => void) | undefined;
    const finish = (error?: string) => {
      if (request.current?.id !== id) return;
      unlisten?.();
      request.current = null;
      setWorking(false);
      if (error) onError(error);
      else {
        try { onQuery(compileSearchIntent(output)); }
        catch { onError("invalidIntent"); }
      }
    };
    const stop = () => {
      unlisten?.();
      void cancelAiStream(id).catch(() => undefined);
      if (request.current?.id === id) {
        request.current = null;
        setWorking(false);
      }
    };
    request.current = { id, stop };
    setWorking(true);
    try {
      unlisten = await listenAiStream(({ payload }) => {
        if (payload.requestId !== id) return;
        if (payload.type === "delta" && payload.channel === "content") {
          output += payload.text;
          if (output.length > 4_096) {
            void cancelAiStream(id).catch(() => undefined);
            finish("invalidIntent");
          }
        } else if (payload.type === "done") finish();
        else if (payload.type === "error" || payload.type === "cancelled") finish("modelFailed");
      });
      if (request.current?.id !== id) { unlisten(); return; }
      await startAiStream({
        requestId: id, providerId: provider.id, baseUrl: provider.baseUrl, model: provider.model,
        requiresKey: provider.requiresKey, messages: [{ role: "system", content: PROMPT }, { role: "user", content: text }],
      });
      if (request.current?.id !== id) void cancelAiStream(id).catch(() => undefined);
    } catch { finish("modelFailed"); }
  }

  return { working, convert, stop: () => request.current?.stop() };
}
